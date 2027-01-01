# Verlauf: Versionen, Befunde und alte Übergaben bis 2.3.0

Aus CLAUDE.md hierher verschoben (22.12.2026, die Abschnitte 2.0.1 bis 2.3.0 am 01.01.2027), Wortlaut unverändert, neueste zuerst. Offene Punkte hier sind überholt: Es gilt
`notes/offene-punkte.md`. Zum Nachschlagen mit grep, nicht zum Ganzlesen.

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

### 1.68.0 (released 24.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 99): Gewinn und Verlust stimmen, Solana wie EVM

Bedienung in der README („Gewinn und Verlust“, „Solana-Positionen“), Aufbau dort unter „Für Entwickler“ („Karten und Geld (ab 1.68.0)“). Was nicht im Code steht:
- **Gewinn/Verlust immer gegen das wirkliche Vermögen prüfen,** nicht gegen die eigene Buchung: `ONLY=result npx tsx e2e/solana-positions-test.ts`,
  `e2e/solana-meteora-positions-test.ts`, `ONLY=U7 npm run e2e:uniswap` (`LOG=1`: jeder Schritt). So fiel auf, dass 1.67.0 nach drei Rebalances auf Meteora
  +0,48 $ zeigte, wo es −3,48 $ waren: Die Miete des Positionskontos kam beim Schließen zurück und ging als „Geld der Position“ mit hinein.
  Jede neue Buchung (neuer DEX, neuer Vorgang) braucht dort einen Schritt. Der Kurs im Bot wird 60 s gemerkt: im Test vorher leeren (`freshPrices`).
- **Nach jeder eigenen Transaktion `touched` (Solana) bzw. `stats.look = undefined` (EVM):** Sonst hält `bookForeignFlows` die eigene Einzahlung für fremdes Geld.
- **„Vorher“-Guthaben:** `readTag` ist nach einer eigenen Transaktion 60 s lang deren Block. Geld, das danach ankommt, fehlt darin. Für Differenzen
  über eine eigene Transaktion `balanceBefore` nehmen (bis 1.67.0 hätte ein Tausch solches Geld für sein Ergebnis gehalten).
- **Alte Aufzeichnungen** lassen sich nicht berichtigen: Bestehende Positionen zählen erst ab dem Update richtig, die Kurve des Gesamtguthabens beginnt neu.
- **Beide Karten aus `position-card.ts`:** Aussehen nur dort ändern. „Aus“ und die Meldung bei „Nur beobachten“ gibt es seitdem auch auf Solana.
- **Miete auf Solana (23.12.2026 an den echten Programmen gemessen):** Raydium 0,0034, Orca 0,0046 (davon 0,0015 für die Ticks), Meteora 0,021 SOL, alles kommt
  zurück; ein fehlendes Tick- oder Bin-Array 0,027 SOL kommt nicht zurück.
- **App-Test:** Die Test-Chain hat kein WETH an der echten Adresse, die Pools CL100 und CL50 laufen auseinander (`moveTo(await tick(), 50)` vor einem Vergleich).
  Gas zählt dort mit etwa 4 $ je Anlegen.
- **e2e-Szenarien einzeln:** `ONLY=U4,U7` in `uniswap-test.ts` (U2 und U3 brauchen U1).
- **Tests:** `npm test` 785, `tsc`, `npm run test:app`, `npm run test:web` 14 ✔, `npm run e2e` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 22 ✔, `e2e:uniswap-v4` 30 ✔,
  `e2e:algebra`, `e2e:solana` 96 ✔, `fork:anlegen` auf Base. Aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all
  --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.67.0 (released 23.12.2026, Branch `claude/peaceful-darwin-288356`, versionCode 98): Sparplan auf ETFs und Aktien, mehr Wege beim Tausch

Bedienung in der README („Sparplan auf ETFs und Aktien“), Aufbau dort unter „Für Entwickler“ („Sparplan auf alles, was handelt“). Messungen je Chain:
`notes/aktien-etf/README.md` („Was der Sparplan kaufen kann“). Was nicht im Code steht:
- **Uniswap-V4-Pools sind beim Tausch nicht mehr auf vier Gebühren beschränkt.** Schlüssel über DexScreener und PositionManager. Auf der Robinhood Chain
  (kein Aggregator) lagen die besten Pools vieler Aktien genau dort.
- **X Layer:** DexScreener antwortet leer, Aktien handeln gegen xBTC, xETH, wSPYx. Deshalb `HUBS` in `prices.ts` und die größten Token der Liste als
  Zwischenschritt. Der Kurs mancher Aktien war dort bis 1.66.3 um gut 40 % zu hoch.
- **Ein Kauf, der mehr zu bringen scheint, als er kostet, heißt: Der Kurs ist falsch** (`PRICE_DOUBT_PERCENT`). Nie als „kostet nichts“ anzeigen. Ausgenommen sind
  die Haupt-Token der Chain (`PriceOracle.isMain`): Dort ist ein Pool einfach besser. Im App-Test treiben die lokalen Pools auseinander, deshalb steht vor den Bots `moveTo(await tick(), 50)`.
- **Hooks ändern ihren Anteil:** Goldstein (gAIX) hob ihn am 23.12.2026 von 0,7 auf 1 %. In Tests nie feste Hook-Gebühren prüfen; die App liest sie
  live. Nachsehen: `notes/hooks/gebuehr-jetzt.ts`.
- **Suche im Formular statt `openPicker`:** `openDialog` schließt den offenen Dialog.
- **App-Test:** IVVc liegt auf der lokalen Chain an seiner echten Adresse, mit Pool ohne Gauge, und erst ab dem Abschnitt Bots: Mit Gauge und von Anfang
  an zählte ihn der Pool-Finder mit („neu gelesen, mit der Chain“ scheiterte).
- **Forks auf der Robinhood Chain:** Der Fork lädt jeden Speicherplatz einzeln (nur die Wege eines Tauschs: 11 min). `FORK_SWAPS=NBIS,gAIX` rechnet den Weg an der
  echten Chain aus (nur lesen) und sendet nur den Tausch auf dem Fork, 1 bis 3 min je Token.
- **Tests:** `npm test` 768, `tsc`, `npm run test:app` 115 ✔, `npm run test:web` 14 ✔, `npm run e2e` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 20 ✔, `e2e:uniswap-v4` 30 ✔,
  `e2e:algebra`, `e2e:solana` 91 ✔, `uniswap-v4-fork`, `hook-fork` (gAIX mit 1,3 %), `fork:anlegen` mit `FORK_SWAPS` (NBIS, gAIX, HAS auf der Robinhood Chain gekauft). Aus einer
  sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft. Nicht am
  Gerät, nicht mit echtem Geld.

### 1.66.3 (released 23.12.2026, Branch `claude/peaceful-darwin-288356`, versionCode 97): Reste der APR-Prüfung, stehendes „lädt …“, Listen

Bedienung in der README („Neu in 1.66.3“ beim Pool-Finder), Aufbau dort unter „Für Entwickler“ („Bücher der Pools“, „Test gegen
Algebra“). Messungen: `notes/apr-pruefung/README.md`. Was nicht im Code steht:
- **Der ungeklärte Abbruch des App-Tests („Chain lädt …“ über 3 min)** war ein Fehler der App: Solange das Suchfeld den Fokus hat, zeichnet
  `render()` die Seite nicht neu, nur `refreshResults()` die Liste. Knopf und Standzeilen blieben stehen. Was sich beim Lesen ändert,
  gehört seitdem auch in `showReading` (`finder-controls.ts`).
- **App-Test:** Jeder Abbruch nennt jetzt Seite, Protokoll und offene Anfragen (`stateOfApp`). Er belegt auch Port + 40 (zweite Chain): Läufe
  nebeneinander brauchen Ports, die sich darin nicht treffen. Tippen direkt nach einer Taste nur als echte Berührung
  (`tapAfterTyping`): Mausklicks von Playwright sind zwei Schritte, dazwischen kann die Seite neu zeichnen.
- **Algebra-Pakete auf npm:** Der veröffentlichte Code-Hash des Pools passt nicht zum veröffentlichten Pool („only pool can call this“);
  `e2e/algebra-artefakte.mjs` setzt den richtigen ein.
- **Raydium** zählt im eigenen Umsatz einen Teil der Tausche nicht: 60 min an der Chain gemessen gegen Raydium und GeckoTerminal
  (`notes/apr-pruefung/README.md`). Die App nimmt den größeren Umsatz, höchstens das Doppelte. Orcas Zahl stimmt.
- **ETF-Pools** (`notes/aktien-etf/README.md`): Der Reiter beginnt mit „Pools nach APR“. Einen Pool auf einen Welt-ETF, den iShares AI
  Infrastructure oder einen Quanten-ETF gibt es auf keiner Chain; statt dessen S&P 500, die KI- und Quanten-Körbe und Quanten-Aktien.
  Neue Quellen, die vorher fehlten: Sitemap von RWA.xyz, Themen-Listen von Jupiter, „Indexes“ von DefiLlama, DiversiFi, Goldstein.
  Neu suchen: `koerbe-suche.ts`, `pools-nach-apr.ts` (Live-Liste mit dem Code der App), Listen mit `scripts/solana-pools.ts`,
  `scripts/rwa-pools.ts` und `scripts/hook-pools.ts`.
- **V4-Pools mit Hook** (`notes/hooks/README.md`): 1.121 Pools gezählt; in die App kommen 53 ab 10.000 $, bei denen der Hook rund um
  Einzahlungen nichts zu sagen hat und ein Tausch höchstens 3 % kostet. Kosten werden an der Chain gemessen, nie einer Quelle geglaubt.
- **Transfergebühr auf Solana:** Gut 200 Token in DefiLlamas Solana-Pools behalten etwas von jedem Transfer (bis 10 %), keine Quelle
  nennt es. `warmMints`/`transferFeeOf` (`solana-positions.ts`) lesen es für die Karten auf dem Bildschirm. Der Nutzer will solche Kosten
  immer vorher und auffällig sehen: Jede neue Kostenart gehört in `feeStrips` (`hook-fee-ui.ts`).
- **`showDashboard` lädt den Solana-Schlüssel mit** (`loadKeyIfMissing`): Vorher fehlte die Solana-Wallet nach der Einrichtung und nach einem
  Start mit unlesbarem Tresor bis zum nächsten Start, im zweiten Fall stand auch der Bot auf Solana still.
- **Gemerkte Listen nach einem Update:** `RwaMarket` und `DexPages` lesen neu, wenn sich der Katalog (`askedFor`) bzw. die Regel (`RULES`)
  geändert hat; vorher blieb bis zu 1 h die alte Liste stehen. Wer in `dex-pages.ts` ändert, welche Pools durchkommen, erhöht `RULES`.
- **Reiter „Pools“ und „ETF & Aktien“ zeigen dasselbe** (Frage des Nutzers, mit Live-Daten geprüft): alle 899 Pools des ETF-Reiters stehen auch
  unter Pools, und umgekehrt fehlt dort keiner auf ETFs, Aktien, Metalle, Rohstoffe oder Körbe. Reine Krypto-Pools nur unter Pools.
- **SolanaView zeichnet den Pool-Finder nicht neu** (`update(this.tab !== 'pools')`): Sonst baut jede Abfrage im Hintergrund die Liste neu auf.
- **App-Test:** Neue Testpools ändern die Zahlen „N Einträge von DefiLlama“ an vier Stellen. Die Suche auf dem neuen Gerät fragt den echten
  Knoten der Robinhood Chain und dauert rund 2,5 min.
- **Fork-Test zum Anlegen auf der Robinhood Chain** mit `FORK_DEAL=1` starten: Der erste Tausch (ETH in USDG über alle Pools) lief sonst in 10 min
  nicht durch.
- **Tests:** `npm test` 752, `tsc`, `npm run test:app` 114 ✔, `npm run test:web` 14 ✔, `e2e:solana` 91 ✔, `fork:anlegen` für Uniswap V4 auf der
  Robinhood Chain (`FORK_DEAL=1`, drei Pools, zwei davon mit Hook). Vor den letzten Änderungen an Listen und Oberfläche, seitdem ist der Bot-Kern
  gleich: `npm run e2e` 80 ✔, `e2e:uniswap`, `pancake`, `sushi`, `uniswap-v4`, `algebra`, `hook-fork`, `uniswap-v4-fork`. Aus einer sauberen
  `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft.
  Nicht am Gerät, nicht mit echtem Geld.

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
- **Ein App-Test von vier brach ab** (Pool-Finder über 3 min „Chain lädt …“): geklärt in 1.66.3.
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

### 1.66.0 (released 22.12.2026 nachts, Branch `claude/great-rubin-x7gzs6`, versionCode 94): Aktien, Risiko, Relay-Schlüssel

Bedienung in der README („ETF & Aktien“, „Risiko jederzeit wechseln“, „Schlüssel geprüft“), Aufbau dort unter „Für
Entwickler“. Was nicht im Code steht:
- **Aktien und Fonds:** Befunde, Adressen, Echtheit und Regeln für echte Pools in `notes/aktien-etf/README.md`. Die Listen
  sind vom 22.12.2026: Neue Token von Coinbase und Robinhood gehen ohne CoinGecko (`--nur-neue`), ganz neu nur mit.
- **Relay mit Schlüssel:** Probe am 22.12.2026 ohne gültigen Schlüssel: `/quote/v3` antwortet ohne oder mit falschem
  Schlüssel mit 401, prüft ihn also vor dem Inhalt (deshalb fragt `checkKey` mit `{}`); `/quote/v2`, Chains und Status gehen
  auch mit falschem Schlüssel. Antworten mit gültigem Schlüssel sind aus Relays Doku nachgebaut
  (`test/helpers/relay-v3.ts`), nicht aufgezeichnet. Bis 1.65.0 las die App sie auf Solana falsch.
- **Risiko:** Neu gemessen mit 9 Coins seit Juli 2021: „Ruhig“ +107 % bei höchstens 29 % Rückgang, „Normal“ +142 % bei 42 %,
  nur halten +58 % bei 79 %. „Normal“ liegt über dem Not-Stopp von 35 %, darum warnt die Frage vor dem Wechsel.
- **Nebenbei gefunden:** Ein Bot, der während der Kursabfrage gestoppt, geändert oder gelöscht wurde, hätte noch gesendet
  (jetzt Prüfung in `act`, `bot-runner.ts`).
- **App-Test, Bilder:** `13l-aktien-nvidia` zeigt unten eine leere Fläche: Das Bild entsteht, während der Filter greift. Die
  Seite selbst schrumpft (nachgemessen).
- **Tests (alle grün):** `npm test` 707, `tsc`, `npm run test:app` 112 ✔, `npm run test:web` 15 ✔, `npm run e2e` 80 ✔,
  `e2e:solana` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 18 ✔, `e2e:uniswap-v4` 24 ✔; aus einer sauberen `git worktree`:
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat
  geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.65.0 (released 22.12.2026 nachts, Branch `claude/funny-darwin-aopvyd`, versionCode 93): echte Tauschkosten, Prüfungen

Bedienung in der README („Welche Breite lohnt sich?“, „Sicherung“, Pool-Wechsler „Auch auf anderen Chains“), Aufbau dort
unter „Für Entwickler“. Was nicht im Code steht:
- **Range automatisch:** Messung der Tauschkosten in `notes/bot-ideen/README.md`, Abschnitt 10 (`tauschkosten.ts`). In
  Pools ab 0,3 % wählt der Bot nach dem ersten Rebalance oft eine engere Range als bisher.
- **Hyperliquid** (`npm run check:hyperliquid`, 22.12.2026): Alle 17 signierten Aktionen (Orders, Stops, Hebel, Storno,
  Spot, große Blöcke, HLP, Überträge) erkennt die echte Börse, 16 Konten von Händlern liest die App richtig. Dabei
  gefunden: `floorTo` verlor bei großen Zahlen die letzte Stelle. Nie eine Order mit Geld geschickt.
- **Relay:** WETH kommt laut Angebot (`details.refundCurrency`) als ETH auf der Start-Chain zurück; vorher fand der
  Pool-Wechsler dann kein WETH für den alten Pool. Den Status echter Bridge-Vorgänge gibt Relay nur mit Schlüssel heraus:
  Die Ankunft bleibt nachgespielt.
- **Durchsicht von 1.64.0:** Eine zurückgeholte Sicherung hätte einen angefangenen Umzug oder wartenden Kauf eines Bots
  fortgesetzt (`settledBot`), und die im Browser freigegebenen Verträge fehlten darin.
- **Pendle:** nicht gebaut, Abschnitt 9 in `notes/bot-ideen/README.md`.
- **Tests (alle grün):** `npm test` 674, `tsc`, `npm run test:app` 109 ✔, `npm run test:web` 15 ✔, `npm run e2e`
  80 ✔, `e2e:solana` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 18 ✔, `e2e:uniswap-v4` 24 ✔; aus einer sauberen `git worktree`:
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat
  geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.64.0 (released 22.12.2026 nachts, Branch `claude/funny-darwin-aopvyd`, versionCode 92): Verdienst, Sicherung, Werkzeuge

Bedienung in der README („Was die Position verdient“, „Tabelle aller Transaktionen“, „Tagesbericht und Wächter“, „Alle
Positionen auflösen“, „Sicherheit“, „HLP-Vault“, Schritt 4 des Rebalance), Aufbau dort unter „Für Entwickler“. Was nicht im
Code steht:
- **Verdienst beginnt mit dem Update:** Für die Zeit davor gibt es keine Daten. Es zählen nur Blicke auf offene Gebühren
  und Rewards; was zwischen dem letzten Blick und dem Abholen dazukommt (höchstens ein Prüfintervall), fehlt.
- **Tausch über Aggregatoren** auf einem Fork von Base ausgeführt (`npm run fork:rebalance`, braucht `mainnet.base.org`,
  publicnode verlangt für ältere Blöcke einen Token): WETH/USDC 0,3 %, 1 WETH, KyberSwap und Velora je gut 0,5 % mehr.
- **Freigaben:** Eine Liste aller früheren Freigaben geben öffentliche RPCs nicht her; geprüft werden bekannte Verträge und
  die seit 1.64.0 im Browser freigegebenen.
- **HLP:** Die Signatur von `vaultTransfer` nahm Hyperliquids Server an (Wegwerf-Schlüssel ohne Konto: „User … does not
  exist“ mit genau dessen Adresse). Nicht mit echtem Geld geprüft.
- **Nebenbei gefunden:** Die Prozentzahl der Summe war viel zu hoch, solange erst ein Teil des Zeitraums aufgezeichnet war
  („+348 %“ im Tagesbericht des App-Tests).
- **Privat senden:** An den vier echten Knoten geprüft (`npm run check:privat`, 22.12.2026, Wegwerf-Schlüssel ohne Geld):
  richtige Chain, drei lehnen wegen fehlenden Guthabens ab, Flashbots nimmt an, ohne das Guthaben zu prüfen (eine Annahme
  dort heißt also nicht, dass sie in einen Block kommt; nach `waitMs` geht sie öffentlich raus). Noch kein echter Tausch.
- **App-Test, Kassenbuch:** Transaktionen der nachgespielten Solana-Kette bleiben dort „offen“ (sie kennt kein
  `getTransaction`). An der echten Kette gelesen (drei Tausche über Jupiter): Gebühr und Mengen stimmen.
- **Tests (alle grün):** `npm test` 671, `tsc`, `npm run test:app` ganz grün 109 ✔ (218 Zeilen), `npm run test:web` 15 ✔, `npm run
  e2e` 80 ✔, `e2e:solana` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 18 ✔, `e2e:uniswap-v4` 24 ✔, `fork:rebalance` 2 ✔; aus einer
  sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen,
  signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

**H. Am Gerät prüfen (nur der Nutzer), aus 1.64.0:** siehe „Neu in 1.64.0“ in `notes/offene-punkte.md`, Teil 2

### 1.63.0 (released 22.12.2026 nachts, Branch `claude/funny-darwin-aopvyd`, versionCode 91): Gewinn und Verlust bleiben

Bedienung in der README („Gewinn und Verlust“), Aufbau dort unter „Für Entwickler“. Was nicht im Code steht:
- **Woran es lag:** (a) Nach jedem Start zählte die Summe nur Positionen, die schon wieder gelesen waren; nicht erreichbare
  Chains fielen heraus. (b) Während eines Rebalance (auch beim Warten auf Gas) verschwand das Ergebnis der Position. (c)
  Ein Rebalance auf einem anderen Gerät oder auf der Seite des DEX ließ die App die neue Position bei null beginnen. (d)
  Solana-Positionen zeichneten gar nichts auf. (e) Auf der Karte steckte der Wert in einem zugeklappten Abschnitt. Welcher
  Fall es beim Nutzer war, ist nicht bekannt. Die Aufzeichnung selbst (`position/<slot>`) ging bei Updates nicht verloren.
- **Solana beginnt mit 1.63.0:** Für die Zeit davor gibt es keine Daten.
- **(c) beruht auf einer Annahme** (`succeeds` in `engine.ts`, `successorScore` in `pnl.ts`): gleicher Pool, höchstens 7
  Tage später, Wert höchstens doppelt oder halb so groß. Unterschiede bis 20 % gelten als Ergebnis, mehr als Ein- oder Auszahlung.
- **Nebenbei gefunden:** Ohne Netz zeichnete sich die Seite über 60-mal pro Sekunde neu, Tipper gingen ins Leere (jeder
  Fehler beim Laden stieß das nächste Laden an). Laden, das das Zeichnen anstößt, braucht deshalb eine Pause nach
  Fehlern (`LOAD_RETRY_MS`, `READ_RETRY_MS`). Der App-Test zählt Zeichnungen ohne Netz (`drawsWithin`).
- **Start ohne Netz, zwei weitere Lücken (der App-Test startet jetzt so):** Die Suche nach Positionen, die die App beim
  Anlegen im Browser verpasst hat, lief nur einmal, 5 s nach dem Start (jetzt `scheduleRecheck` in `main.ts`). Die
  Pool-Listen kamen erst wieder, wenn man die App weglegte und neu öffnete (jetzt `retryLater` in `pool-finder.ts`).
- **Tests (alle grün):** `npm test` 631, `tsc`, `npm run test:app` ganz grün 103 ✔ (das Protokoll listet sie am Ende noch einmal, also 206 Zeilen; „202“ bei 1.62.0 waren 101), `npm run test:web` 14 ✔, `npm run e2e`
  78 ✔, `e2e:solana` 80 ✔; aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all
  --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.906.999 Bytes). Nicht am Gerät, nicht mit
  echtem Geld. `e2e` und `e2e:solana` liefen auf `749cc89`; danach änderten sich nur `src/app/main.ts` und `src/app/pool-finder.ts`.

**G. Am Gerät prüfen (nur der Nutzer), aus 1.63.0:** Steht der Gewinn/Verlust direkt nach dem Update da, auf der Übersicht
und auf jeder Karte? Bleibt er beim nächsten Rebalance stehen?

### 1.62.0 (released 22.12.2026 nachts, Branch `claude/funny-darwin-aopvyd`, versionCode 90): Solana zieht um und verzinst

Bedienung in der README („Pool-Wechsler → Auf Solana“, „Zins-Optimierer“ mit Chain „Solana“), Aufbau dort unter „Für
Entwickler“. Was nicht im Code steht:
- **Pool-Wechsler auf Solana, live geprüft (nur lesen, 22.12.2026):** für neun Paare aus DefiLlama den eigenen und den
  besseren Pool an der Chain gefunden, Kosten je 0,001 SOL (die Arrays gab es schon), 3.000 $ brächten 47 bis 182 $ im
  Monat mehr, z. B. SOL/USDC Raydium 0,04 % 49 % → Meteora Bin-Schritt 4 106 %. Dabei gefunden: Der beste Meteora-Pool
  hat oft Bin-Schritt 4 und reicht nur ±1,4 %; solche Pools scheiden für breitere Positionen jetzt vorher aus
  (`reachOfRange`, `SolanaPoolRef.rangePercent`), auch beim Hinweis an der Karte.
- **Unichain:** Uniswap V3 und V4 behalten dort nichts von den Gebühren (`feeProtocol` 0 an 28 Pools gelesen); die App
  rechnete mit einem Viertel bis Sechstel, die APR dort war also zu niedrig.
- **KyberSwap und Velora auf Forks ausgeführt** (`npm run fork:aggregator`, neu): Base und Arbitrum, je drei Tausche
  (ETH → USDC → cbBTC/WBTC → ETH), Ergebnis zwischen −0,24 % und 0 zum Angebot; KyberSwaps dritter Tausch auf Base kam
  wegen des langsamen RPC nicht dran. Velora schickt gern über Marktmacher (`elfomo`, `metric-v1`), deren Preise auf einem
  Fork nicht mehr gelten: dort Revert, mit `eth_call` an der echten Chain geht dieselbe Transaktion durch.
- **Ernte-Bot auf Solana:** nicht nötig. Merkl hat kein Solana (72 Chains, 22.12.2026); Rewards von Orca, Raydium und
  Meteora hängen an der Position und kommen mit „Abholen“ bzw. Compound.
- **Tests (alle grün, Endstand `c6a49ce`):** `npm test` 621, `tsc`, `npm run test:app` ganz grün 202 ✔ („27003 in 2236
  Multicall3-Anfragen, 438 einzeln“; Screenshots `44h`, `44i`), `npm run test:web` 15 ✔, `e2e:solana` 80 ✔ (neu: Umzug Raydium → Meteora → Raydium mit den echten Programmen, 593 → 593 → 587 $);
  aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0
  Warnungen, signiert, Zertifikat geprüft (APK 2.903.039 Bytes). Nicht am Gerät, nicht mit echtem Geld.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.62.0:** an einer Solana-Position mit Hinweis „Besserer Pool“ → „Von selbst
umziehen“, erst Testmodus (nach 24 h „Test: … umziehen“), dann klein automatisch; Zins-Optimierer mit Chain „Solana“.

### 1.61.0 (released 22.12.2026 abends, Branch `claude/funny-darwin-aopvyd`, versionCode 89): Bots auf Solana

Bedienung in der README („Sparplan, Kurs-Order und Gas-Wächter auf Solana“, „Dollar verzinsen“, Hinweis „Besserer Pool“),
Aufbau dort unter „Für Entwickler“. Was nicht im Code steht:
- **Jupiter Lend** (jlUSDC, jlUSDT, jlUSDG) am 22.12.2026 live geprüft: Quote 100 und 20.000 $ hin und zurück ohne Verlust
  (Route „Jupiter Lend Earn“), Einzahlung von 100 USDC mit `SolanaTrader.check` simuliert (nichts signiert). Kamino
  zahlt laut DefiLlama in manchen Vaults 5 bis 8 %; ob deren Anteile auch über Jupiter gehen, ist nicht geprüft.
- **Besserer Pool auf Solana:** DefiLlama nennt bei Orca keine Gebühr; mit mehreren Orca-Pools desselben Paars gibt es
  deshalb keinen Hinweis. Beispiele am 22.12.2026: SOL/cbBTC 176 % (Meteora) statt 49 % (Orca), HYPE/SOL 158 statt 106.
- **Fehler gefunden:** Ein nachträglich gebuchter Kauf des Portfolio-Traders (`settleInFlight`) zählte doppelt fürs
  Tageslimit (`recordAction` zählt schon).
- **Daten neu:** Token-Liste (882 Token) und ETF-Katalog (482 Token, 221 Pools), beide vom 22.12.2026. `token-liste.mjs`
  behält jetzt Token der letzten Liste mit genug Liquidität; seine Nachkommastellen kamen vorher nie an (jetzt
  Multicall3). Der Lauf von CoinGecko dauerte ohne Schlüssel gut eine Stunde.
- **Der App-Test fand drei Fehler der App:** (1) Nach Enter im Suchfeld (Pools, Vaults, ETF) klappte der Timer des
  letzten Tippens eine gerade mit „Mehr“ geöffnete Liste wieder zu. (2) „Auf Solana kaufen“ im ETF-Reiter zeigte im
  Tausch manchmal noch das vorherige Ziel (`SolanaView.preset` ohne `version++`). (3) Ein Token mit einem Pool von 99 $
  galt in der ETF-Karte als gehandelt (jetzt erst ab 1.000 $).
- **Tests (alle grün, Endstand `4afd6ad`):** `npm test` 612, `tsc`, `npm run test:app` ganz grün 200 ✔ („27201 in 2266
  Multicall3-Anfragen, 439 einzeln“; neu: Kurs-Order auf Solana, „Dollar verzinsen“, Hinweis „Besserer Pool“), `npm run
  test:web` 15 ✔, `e2e:solana` 78 ✔; aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all
  --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.900.359 Bytes). Der App-Test läuft
  auch aus einer `git worktree` (Symlinks auf `e2e/.soldeps` usw., eigener `E2E_PORT`), so gehen mehrere nebeneinander.
  Nicht am Gerät, nicht mit echtem Geld.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.61.0:** Reiter Bots → Sparplan → Chain „Solana“ erst im Testmodus, dann klein;
Solana-Karte: „Verzinsen“ mit kleinem Betrag und wieder „Zurück“; Hinweis „Besserer Pool“ an einer Solana-Position.

### 1.60.0 (released 22.12.2026 abends, Branch `claude/funny-darwin-aopvyd`, versionCode 88): Teil 4 der offenen Punkte

Bedienung in der README („Neu in 1.60.0“ im Pool-Finder, „Uniswap V4 → Finden“, Thena, KittenSwap, „SOL staken“), Aufbau
dort unter „Für Entwickler“. Was nicht im Code steht:
- **Uniswap-V4-Suche** (`src/owner-scan.ts`): an echten, Monate alten Positionen geprüft (nur lesen): Ethereum 13 s, BNB
  Chain 14 s, Base 19 s; Robinhood Chain (4,56 Mio. Nummern) fand 2 von 3 in 82 s, der Rest kommt mit der nächsten Suche.
- **Fables ungestakt** lohnt oft mehr als die FABLES (gemessen über alle Swaps eines Tages, 22.12.2026, ±1,5 %):
  ETH/USDG 589 % vor Claim-Gebühr gegen 199 %, USDG/cbBTC 425 gegen 63, USDG/NVDA 715 gegen 146. Der Schalter „Erträge“ an
  der Position zeigt beide Werte. Pools ohne FABLES bringen in Dollar wenig (meist unter 35 $ am Tag für alle zusammen).
- **Gebühren-Pools** von Thena und KittenSwap haben je einen eigenen Deployer (`THENA_FEE_DEPLOYER`,
  `KITTEN_FEE_DEPLOYER`, an der Chain über `customPoolByPair` geprüft).
- **Anteil des Protokolls** (`lpShare`) an den zwei größten Pools je Stufe gelesen; Unichain nur angenommen.
- **Start:** `new Interface` auf Modulebene ist tabu, immer `lazyInterface` (`src/lazy-interface.ts`).
- **Beim Testen gefunden:** Solange das Suchfeld den Fokus hat, zeichnete die App die Liste nicht neu; nachgeladene Pools
  fehlten beim Tippen (`AppUi.refreshResults`).
- **Tests (alle grün, Endstand `96dd897`):** `npm test` 599, `tsc`, `npm run test:app` ganz grün 196 ✔ („26640 in 2215
  Multicall3-Anfragen, 439 einzeln“; neu: Filter-Knopf und Chips, „SOL staken“ `39a-sol-staken`, Liste beim Tippen),
  `npm run test:web` 15 ✔, `npm run e2e` 78 ✔, `e2e:uniswap`/`pancake`/`sushi` je 18, `e2e:uniswap-v4` 24, `e2e:solana` 78,
  `e2e:walletconnect` 12; aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all
  --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.886.523 Bytes).
- **Forks:** Vaults auf **Ethereum** (`FORK_DEAL=1 FORK_CHAIN=1 VAULTS=4 npm run fork:vaults`, neu: `FORK_DEAL` legt die USDC
  direkt ins Wallet, der Tausch über publicnode hing) und **OP Mainnet** (ganzer Lauf) grün; Fables in vier Teilen
  nebeneinander (`FABLES_TEIL=cbbtc|gld|stream|eth`, je eigener `E2E_PORT`) grün. Stolpersteine des Tests: Der Pool
  USDG/GLD hat auf einer Seite der Range keine Liquidität mehr (`pushOut` geht dann auf die andere), und das Nachlegen
  des Bots bringt der eigenen Position ein paar Gebühren. Nicht am Gerät, nicht mit echtem Geld.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.60.0:** Reiter Pools: Filter-Knopf neben der Suche, Chips der gesetzten
Filter; Chain „Unichain“ und „Robinhood Chain“ mit neuen Pools; Fables-Karte mit „Ohne Staken“; Positionen → „Uniswap
V4-Positionen der Wallet suchen“ (auch alte); Solana-Karte: „SOL staken“ mit kleinem Betrag; Start der App schneller?

### 1.59.0 (released 22.12.2026 abends, Branch `claude/funny-darwin-aopvyd`, versionCode 87): Rewards bei Merkl

Bedienung in der README („Rewards bei Merkl“, „Neu in 1.59.0“ im Pool-Finder), Aufbau dort unter „Für Entwickler“
(„Rewards bei Merkl (ab 1.59.0)“). Was nicht im Code steht:
- **Ergebnis der Prüfung 4.2 an der Chain (22.12.2026, nur lesen):** Camelot V3 ohne Farming (`farmingAddress()` 0);
  QuickSwap V3: Farming-Center `0x7F28…1E78`, 30 von 178 Pools mit `activeIncentive`, alle mit Rate oder Vorrat 0;
  Pharaoh nur PHAR, Ramses nur RAM (holt der Bot schon); Merkl für beide keine Kampagne auf Polygon/Arbitrum. Was
  wirklich liegen blieb: Merkl-Rewards ohne Ernte-Bot.
- **Merkl zahlt manche Rewards über Hüllen** (USDe auf Base `0x6Ff4…44E2` → `0x5d3a…ef34`): am Fork gefunden. Der
  Ernte-Bot (1.15.0 bis 1.58.0) holte sie ab, tauschte sie aber nie (sah kein Guthaben der Hülle). Jetzt
  `claimedTokens` aus den Transfers der Transaktion.
- **Kampagnen-Typen** im Finder, deren Pools zur Factory der App gehören (an der Chain geprüft): HYPERSWAP, PROJECT_X,
  PHARAOH, FLUXION, QUICKSWAP_ALGEBRA. Bewusst nicht: UNISWAP_V4_SUBSCRIPTION (Position muss angemeldet werden),
  QUICKSWAP_ALGEBRA_12 auf Base (QuickSwaps Algebra-Integral-DEX, 8 kleine Pools zu 6 $ am Tag, kennt die App nicht).
- xSWAP (Rewards von HyperSwap) bewertet Merkl wie SWAP; ob man es 1:1 tauschen kann, ist nicht geprüft.
- **Tests (alle grün, Endstand):** `npm test` 583 (neu `test/merkl-rewards.test.ts`, `test/pool-finder.test.ts`), `tsc`,
  `npm run test:app` ganz grün 194 ✔ („26291 in 2155 Multicall3-Anfragen, 462 einzeln“; neu „Rewards bei Merkl“,
  Screenshots `5m-merkl-rewards`, `5n-merkl-abholen`), `npm run test:web` 14 ✔, aus einer sauberen `git worktree`:
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat
  geprüft (APK 2.877.179 Bytes),
  **neu `npm run fork:merkl`** auf Base und Robinhood Chain (echter Distributor, echte Beweise, je 3 Wallets),
  `FORK_DEAL=1 FORK_CHAIN=4663 FORK_DEXES=uniswap-v4 npm run fork:anlegen` (Kampagnen-Pool USDG/DKNG über seine Id,
  300 USDG, Rest 3,06), Finder live: alle 30 laufenden Kampagnen. `npm run e2e` nicht erneut (Rebalancer
  unverändert). Nicht am Gerät, nicht mit echtem Geld.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.59.0:** Übersicht: Karte „Rewards bei Merkl“ (nur wenn etwas offen ist),
„Abholen“ mit kleinem Betrag, „Auszahlen als“; Pool-Finder, Chain „Robinhood Chain“: Pools mit Abzeichen „Merkl +… in
USDG“.

### 1.58.0 (released 22.12.2026, Branch `claude/funny-darwin-aopvyd`, versionCode 86): Solana-Positionen

Bedienung in der README („Solana-Positionen“, „Neu in 1.58.0“), Aufbau dort unter „Für Entwickler“ („Einstellungen und
Rechnung (ab 1.58.0)“). Was nicht im Code steht:
- **Umstellung bestehender Positionen** (`loadSlots`): automatische behalten 600 s Wartezeit (`OLD_WAIT_SECONDS`), alle
  anderen und neue 30 s; 24 h Compound wurde „automatisch“. Dem Nutzer so gesagt.
- **Gebühren-APR von Orca/Raydium** war vorher brutto (Protokoll: Orca 13 %, Raydium 12 % + 4 % Fonds), an den APIs
  nachgerechnet (22.12.2026, SOL/USDC Orca 23.018 $ am Tag × 0,87).
- **GeckoTerminal** drosselt aus der Sandbox schnell (HTTP 429), dann Hyperliquids Schwankung (`hooks.volatility`).
- **Beim Testen gefunden:** SOL-Kauf fiel aus, wenn Jupiter den Token des Pools nicht kennt (jetzt über den Pool-Kurs)
  und wurde vor dem Einzahlen nicht noch einmal versucht. Ein Schutz, der mitten im Rebalance auslöst, hält ihn jetzt
  nach der offenen Transaktion an (`runJob`); ein gescheitertes Auflösen wird nach 1, 2, 5, 15 min wiederholt.
- **Tests (alle grün, Endstand):** `npm test` 575 (neu `test/solana-bot.test.ts` mit `test/helpers/fake-orca.ts`, Schutz in
  `test/bot-runner.test.ts`), `tsc`, `npm run e2e:solana` (Orca/Raydium 42, Meteora 9, Bot 18 mit „0,002 SOL im
  Wallet“ und Schutz, Meteora-Bot 7; die Fremd-Tausche in `solana-clmm-test.ts` haben jetzt Grenzpreise, SPYx/SOL ist
  dünn), `npm run e2e` 78 ✔, `npm run test:app` ganz grün 192 ✔ („26444 in 2177 Multicall3-Anfragen, 456 einzeln“;
  Screenshots `44`…`44d`), `npm run test:web` ✔, aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit
  `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.872.275 Bytes). Live
  (nur lesen): Tabelle für SOL/USDC, GLDx/USDC (Orca), SOL/USDC, QQQx/USDC (Raydium), SOL/USDC (Meteora). Nicht am
  Gerät, nicht mit echtem Geld.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.58.0:** Karte einer Solana-Position: „Range & APR“ aufklappen (Netto je
Breite), Range „automatisch“, Wartezeit, „Schutz“ erst im Testmodus; „Auflösen“ mit „Auszahlen als USDC“ klein.

### Übergabe (21.12.2026 abends, dreizehnter Stand)

**Aufträge dieser Session** (Branch `claude/funny-darwin-aopvyd`): zuerst nur ein Foto einer Meldung (Arbitrum, Aero
WBTC/USDC, ±0,5 %): „Rebalance pausiert: 5 Fehler beim Schritt „Rewards tauschen“ … insufficient funds for intrinsic
transaction cost … have 29980921885289 want 40176741769614“. Ursache: das ETH auf Arbitrum ging aus (0,00003 ETH), die
Node verlangt Gaslimit × Obergrenze (2 × Grundpreis); bei engen Ranges viele Rebalances. Gebaut: „wenig Gas“
(Abschnitt unten). Dann mit Keystore und einem Foto der Antwort der parallelen Session
(`claude/laughing-franklin-p5mzi5`, „Compound nach Gas lohnt sich, halb fertig … Als Nächstes: … Release 1.57.0“):
**„Das ist alles implementiert?“**, dann **„Weiter“**. Ihre 4 Commits (Pool-Wechsler über Chains, Compound nach Gas
halb fertig) hier zusammengeführt (Konflikt nur in CLAUDE.md), Compound nach Gas fertig gebaut, **1.57.0 released**
(versionCode 85, alles aus beiden Branches).

**Dem Nutzer gesagt:** sofort etwas ETH auf Arbitrum ins Wallet (Bridge), dann „Jetzt weiter“; die Tokens liegen bis
dahin im Wallet. Am Gerät nicht geprüft. Danach **„Weiter“**: neue Bot-Ideen gemessen (G5 unten, Skripte und Zahlen in
`notes/bot-ideen/`). Antwort auf die Frage zu G5 (Standard-Wartezeit 15 min bzw. „Wartezeit automatisch“):
**„Nein daran Nix ändern“**: Wartezeit bleibt 30 s, nichts gebaut, nicht wieder vorschlagen. Dann „Was ist noch
offen?“ und **„Nochmal vollständige Analyse was noch zu tun ist / Das klingt unvollständig“**: alle offenen Punkte
aus Übergaben, README, Notizen und Code geprüft und in **`notes/offene-punkte.md`** zusammengeführt (die gilt jetzt
statt der verstreuten Listen weiter unten). **Als Nächstes:** Antwort des Nutzers, welcher Punkt aus Teil 4 zuerst.

**Werkzeuge dieser Session** von Hand nach `/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6,
`maven-mirror.gradle`, `xlint.gradle`); Keystore im Scratchpad dieser Session (`keys/`), in einer neuen Session weg.

### 1.57.0 (released 21.12.2026 abends, Branch `claude/funny-darwin-aopvyd`, versionCode 85)

Inhalt: wenig Gas (unten), Pool-Wechsler über Chains und Relay-Drosselung (Abschnitt „Auf dem Branch für 1.57.0“
weiter unten, aus `claude/laughing-franklin-p5mzi5`), Compound nach Gas:
- **Compound „automatisch (nach Gas)“** (Kern aus `00aff33`, Rest in `c9a3917`): `SlotSettings.compoundAuto` (`newSlot`
  an, `AppSettings.compoundAutoDefault`: Positionen mit 24 h einmal umgestellt, andere Stunden und „aus“ bleiben;
  Patch `compoundHours: 'auto'`, Zahl schaltet es aus; `slotConfig` gibt `compoundAuto` und mindestens 24 h als Plan
  ohne Preise), Auswahl „automatisch (nach Gas)“ in „Neue Position“ und „Einstellungen“ (`compoundSelect`,
  `compoundValue`), Karte „automatisch bei etwa X $ Erträgen (gerade Y $) · nächster ca. …“ (`compoundRow`),
  Engine-Protokoll, Pool-Wechsler übernimmt es, `compoundWorth` zählt behaltene Rewards (`rewardCarry`) mit. README
  (Auto-Compound, Variable `AUTO_COMPOUND_STUNDEN=auto`, Für Entwickler), `.env.example`.
- **Tests (alle grün, Endstand `c9a3917`):** `npm test` 560 (neu `test/compound-timing.test.ts`, Umstellung und Patch in
  `test/settings.test.ts`), `tsc`, `npm run e2e` ganz grün 78 ✔ (neu **Y**: unter dem Ziel kein Compound, nach 2
  Runden Gebühren Compound ab 17,89 $ in einem Durchlauf, gleich danach keiner), `npm run test:app` ganz grün 192 ✔
  („26095 in 2119 Multicall3-Anfragen, 454 einzeln“; neu: „Neue Position“ steht auf „auto“, Karte „Auto-Compound
  automatisch“, gespeichert `compoundAuto`; Schalter „Auch auf anderen Chains“ des Pool-Wechslers), `npm run test:web`
  14 ✔, aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0
  Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.863.735 Bytes). Nicht am Gerät, nicht mit echtem
  Geld; Pool-Wechsler über Chains nur mit nachgespieltem Relay.

**F. Am Gerät prüfen (nur der Nutzer), aus 1.57.0:** Arbitrum-Position nach dem Auffüllen von ETH: Rebalance läuft zu
Ende; bei wenig ETH im Protokoll „Gebühren-Obergrenze … gesenkt“ bzw. „⛽ Gas aus dem Budget nachgekauft“; ohne ETH
Karte „⛽ Im Wallet ist zu wenig ETH …“ mit „Zur Bridge“. Karte „Auto-Compound automatisch bei etwa … $“. Ein
Pool-Wechsler mit „Auch auf anderen Chains“ erst im Testmodus.

### 1.57.0, Teil wenig Gas (released 21.12.2026 abends)

- `src/chain.ts`: `GasShortError` (`have`, `want`, Text „Zu wenig ETH für Gas auf …“), `gasShortOf` (Antwort der Node
  „have … want …“), `fitFeeCap`/`minFeeCap` (Obergrenze runter auf das Guthaben, mindestens 1,25 × Grundpreis + Tip),
  `Chain.sendOnce` liest das Guthaben mit, `estimateWithLittleGas` (gescheiterte Schätzung noch einmal ohne Gebühren:
  Nodes schätzen nur bis Guthaben / Obergrenze; so kam im e2e auch Aeros „GL“ beim Staken). `sendAndWait` ebenso.
- Rebalancer: `GasShortError` zählt nicht als Fehler (`onGasShort`): Reward-Tausch auslassen (`keepReward`,
  `BotState.rewardCarry`), sonst Gas aus dem Budget (`planGasTopUp`, `stepGasTopUp`, TxKinds `gasSwap`/`gasUnwrap`,
  `RebalanceState.gasTopUp`), sonst warten (`gasShort`, 5 min, eine Meldung, Karte mit „Zur Bridge“). Vorbeugend
  `checkGasForRest` einmal je Rebalance (vor `swapReward`/`swap`, ohne passenden Token noch einmal bis `mint`,
  `gasCheckedStep`). `BotState.txFeeWei` (Mittel der Belege). Reward-Tausch nur ab 3 × Gas (`rewardWorthSwapping`,
  nur Rebalances). `walletTokens` reserviert Budget und behaltene Rewards. Gas-Wächter handelt, wenn alle offenen
  Vorgänge der Chain auf Gas warten (`Engine.chainWaitsForGas`, `BotPlan.buysGas`).
- Tests: `test/gas-short.test.ts` (6, mit der Antwort der Node vom Foto), Gas-Wächter in `test/bot-runner.test.ts`,
  e2e **Q** (WETH9 an der Adresse von Base mit Pool zu USDC; ETH nach dem Abziehen gekürzt → USDC → WETH → ETH;
  ohne ETH: wartet, eine Meldung, nach „Jetzt weiter“ fertig) und **K** (teures Gas: AERO behalten, beim nächsten
  Rebalance mitgetauscht).
- **Tests (alle grün, Stand `e3524bc` + Toleranz in Q + engeres Muster in `gasShortOf`):** `npm test` 552, `tsc`,
  `npm run e2e` ganz grün 76 ✔ (Q: 0,0048 ETH aus 19 USDC des Budgets, nach dem Haupttausch, weil das Budget vorher nur
  WETH war; Q2: „⛽ Rebalance wartet …“ einmal, nach `resume` fertig; K: 14,5 AERO behalten, im nächsten Rebalance
  mitgetauscht), `npm run test:app` ganz grün 192 ✔ („26023 in 2101 Multicall3-Anfragen, 455 einzeln“),
  `npm run test:web` 14 ✔. Nicht gelaufen: Android-Build (Werkzeuge ohne Android-SDK eingerichtet, kein Keystore),
  Forks. Werkzeuge dieser Session: Foundry und solc unter `/opt/conan-tools/tools` (ohne Android-SDK und Gradle).
- **Dem Nutzer gesagt:** sofort etwas ETH auf Arbitrum ins Wallet (Bridge), dann „Jetzt weiter“; die Tokens liegen
  bis dahin im Wallet. Am Gerät nicht geprüft.

### Übergabe (20.12.2026 nachts, elfter Stand)

**Aufträge dieser Session** (Branch `claude/laughing-franklin-p5mzi5`, Keystore im Scratchpad dieser Session), der Reihe
nach: „Weiter mit Übergabe und alle offenen Punkte der Reihe nach abarbeiten / … neue revolutionäre bots …“, „Du hast
alle Freigaben die du brauchst“, „Nochmal ich habe das Gefühl das das rebalancing manchmal nicht korrekt ist oder
falsche Ausgangskurse genommen werden / Insbesondere bei rebalancing unter 1% / Das muss optimiert werden / Allgemein muss
das rebalancen viel schneller erfolgen“, dann (Wortlaut) **„Bitte weitermachen / Und alles der Reihe nach abarbeiten /
Also weiteren to do aufnehmen Ich habe gerade bei ink Probleme gehabt mit dem bot Pool zu eröffnen / Dauernd execution
error / War bei eth einmal auch der Fall / Die App muss reibungslos funktionieren hier geht es um Geld / Und wie gesagt
weiter an den bots arbeiten weitere revolutionäre Ideen“**, dann **„Weiter, Release 1.54.0 bauen und dann die Bots“**,
zuletzt (21.12.2026) **„Weiter“**.

**Erledigt und released:** 1.54.0 und **1.55.0** (G1 Range-Optimierer, Abschnitt „1.55.0“ unten). G2 gemessen (lohnt
sich nicht, siehe G2). **1.56.0 released** (G3 Pool-Wechsler, Abschnitt „1.56.0“ unten).

**Stand 21.12.2026 nachmittags (Auftrag „Weiter“, dann „Alles sichern“), nicht released, alles auf dem Branch gepusht:**
G4 abgearbeitet, Abschnitt „Auf dem Branch für 1.57.0“ unten. **Als Nächstes, der Reihe nach:**
1. Compound „Automatisch (nach Gas)“ fertig bauen (Regel im Rebalancer ist drin, Commit `00aff33`; offen siehe unten).
2. `npm test`, `tsc`, `npm run e2e`, `npm run test:app`, `npm run test:web`, Build mit `-Xlint:all`, Release 1.57.0
   (versionCode 85) wie üblich, README „Ab 1.57.0“.
3. Danach: neue Bot-Ideen sammeln und messen (der Nutzer will weiter „revolutionäre Ideen“).

**Vor jeder Arbeit** (wie im neunten Stand): mit vollem Klon (`git fetch --unshallow`) prüfen, ob ein anderer Branch
Commits hat, die nicht hier sind: `for b in $(git branch -r | grep -v HEAD); do n=$(git rev-list --count HEAD..$b);
[ "$n" -gt 0 ] && echo "$b $n"; done`. Stand beim Release 1.54.0: nur die bekannten alten (`festive-ramanujan` 3,
`hopeful-euler` 1, `lucid-hawking` 1, `wip-mehrere-chains` 1, bewusst nicht übernommen) und `fables-daten` (Spiegel).

**Umgebung dieser Session:** persönliche Umgebung „Trading-bot-“ `env_018QiqbEyVEaUDoa4b7ntUho` mit dl.google.com,
api.hyperliquid.xyz, yields.llama.fi, mainnet.base.org, base-rpc.publicnode.com, ethereum-/bsc-/avalanche-c-chain-
rpc.publicnode.com, arb1.arbitrum.io, mainnet.optimism.io, rpc.mainnet.chain.robinhood.com, rpc.hyperliquid.xyz,
rpc.hypurrscan.io, rpc-gel.inkonchain.com, rpc.xlayer.tech, rpc.mantle.xyz, solana-rpc.publicnode.com, lite-api.jup.ag,
api.dexscreener.com, api.coingecko.com, www.fables.fi (nicht: rpc-qnd.inkonchain.com, die zweite RPC von Ink).
Werkzeuge von Hand nach `/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6, `maven-mirror.gradle`,
`xlint.gradle`; Skript im Scratchpad `setup/tools.sh`, etwa 5 min), `npm ci`, `android/local.properties`,
`e2e/vorbereiten.sh`. (Ein Setup-Skript kam erst am 22.12.2026 dazu, siehe ganz oben.)

### Alte Liste der offenen Punkte (Stand 20.12.2026 nachts, überholt: es gilt `notes/offene-punkte.md`)

**G. Bots, Auftrag des Nutzers („weitere revolutionäre Ideen“), der Reihe nach:**
1. **Range-Optimierer** (released in 1.55.0). Messung (Skripte nur im Scratchpad `range-opt/`, Stundenkerzen
   von Hyperliquid 26.5.–20.12.2026; mehr gibt `candleSnapshot` für 1h nicht): Wer eine Range bei jedem Verlassen neu um
   den Preis legt, verliert gegenüber Halten den festgeschriebenen Impermanent Loss (LVR), etwa σ² · `lvrPerVariance(w)`
   im Jahr (Milionis et al.; ±1,5 %: 16,7 · σ²; für kleine w ≈ σ²/(4w), also wie die APR etwa ∝ 1/Breite), dazu Tausch
   und Gas je Rebalance (≈ σ²/ln(1+w)² im Jahr, ∝ 1/Breite²). Nötige APR, nur um gleichzuziehen (Simulation, ohne
   Aufzinsen): ETH ±0,5 % ≈ 1.640 %, ±1,5 % ≈ 610 %, ±3,5 % ≈ 270 %, ±10 % ≈ 110 %; BTC ±1,5 % ≈ 410 %; SOL ±1,5 % ≈
   760 %; HYPE ±1,5 % ≈ 1.370 %. Formel und Simulation stimmen auf ±25 %. Folge: Schlägt die APR den LVR, lohnt eng bis
   zur Breite 2·Kosten/Vorsprung; sonst verliert jede Breite, eine breite am wenigsten. Gebaut: `src/range-economics.ts`
   (`netRange`, `bestNetRange`, `earningApr`, `rebalanceCosts`, `annualVolatility`, `pairVolatility`),
   `src/app/pair-volatility.ts` (`PairVolatility`, über `Engine.pairVolatility()` geteilt), Netto-Zeile unter „Range &
   APR“ (`netRangeText`), Range-Wahl „Automatisch“ in den Dialogen „Range & APR“ und „Neue Position“ (`RangeSetting`
   `{ art: 'auto' }` → `Config.autoRange`; Rechner-Bot `RANGE_BREITE_PROZENT=auto`): `Rebalancer.chooseAutoPercent` im
   Schritt swap aus `AUTO_RANGE_WIDTHS` (0,5…20 %), `RebalanceState.autoPercent` (0 = keine Wahl), ohne Schwankung oder
   APR die Breite vom Start. Tests siehe Abschnitt „1.55.0“.
2. **Delta-neutrale Position: gemessen, nicht gebaut.** Simulation (Scratchpad `dn/sim.mjs`, `dn/*-funding.json`:
   Stundenkerzen und Funding von Hyperliquid 26.5.–20.12.2026; LP ±w neu um den Preis bei jedem Verlassen, Short des
   Basis-Tokens, nachgezogen ab 10 % Abweichung, Taker 0,045 % + 0,01 %, Marge 2× = 25 % mehr Kapital, ohne Aufzinsen):
   Die Absicherung nimmt das Kursrisiko, nicht den LVR. Funding brachte dem Short nur +2…4 % im Jahr. Ergebnis je Jahr aufs
   Kapital, abgesichert gegen ohne: ETH ±10 % APR 100 %: +8 % gegen +2 %; APR 300 %: +168 % gegen +200 %; ±1,5 % APR 600 %:
   +23 % gegen +47 % (Nachziehen kostet 36 %/J); BTC ±20 % APR 100 %: +58 % gegen +27 %; HYPE (stieg) überall schlechter.
   Nur bei breiten Ranges mit wenig APR etwas besser (weniger Schwankung), sonst kostet die Marge und das Nachziehen mehr
   als es bringt. **Entscheidung:** nicht bauen; die Netto-Zeile und „Range automatisch“ decken den eigentlichen Hebel
   (APR gegen LVR) ab. Dem Nutzer so berichten.
3. **Pool-Wechsler** (released in 1.56.0): Abschnitt „1.56.0“ unten.
4. **Gemessen am 21.12.2026** (Skripte nur im Scratchpad `xchain/`, `range-opt/skew*.mjs`, `compound/sim.mjs`):
   - **Pool-Wechsler über Chains: gebaut** (Branch, für 1.57.0). DefiLlama-Schnappschuss: bei 38 von 272 größeren
     Pools zahlt dasselbe Paar anderswo klar mehr als der beste Pool der eigenen Chain (fast immer Aero auf Base).
     Geschichte Aug. 2025–Okt. 2026 (alte Aerodrome-Serien, die neuen `aero-slipstream` haben erst 8 Tage): ETH/USDC
     Arbitrum → Base Vorsprung an 77 % der Tage, BTC/ETH 73 %, BTC/USDC Ethereum → Base 100 %, gegen OP nur 34 %;
     Strecken 60–216 Tage. Relay-Angebote (echte, v2): USDC 0,01 %, ETH 0,08 %, WBTC → cbBTC 0,29 %.
   - **Asymmetrische Range nach Trend: nicht gebaut.** Stundenkerzen ETH/BTC/SOL/HYPE 26.5.–20.12.2026, Neigung ¼
     bzw. ½ zur Seite der EMA (24/72/168 h) oder des letzten Ausstiegs: kein beständiges Plus über Coins und Breiten
     (±1,5/3,5/10 %), aber fast immer **mehr** Rebalances (die enge Seite wird schneller verlassen). Dem Nutzer so
     berichten.
   - **Compound-Zeitpunkt nach Gas: lohnt sich, im Bau.** Optimum: compounden, wenn die Erträge √(2·Gas·Wert)
     erreichen. Ein Jahr simuliert: Ethereum 10.000 $ / 50 % / 7 $ Gas: täglich +32 %, nie +50 %, optimal +62 %;
     Base 300 $ / 100 %: täglich +157 %, optimal +167 %; Base 50.000 $ / 300 %: optimal (alle 5 h) +1.902 % statt
     +1.882 %.

5. **Gemessen am 21.12.2026 abends** (`notes/bot-ideen/README.md`, eigener LP-Simulator auf Kerzen von Hyperliquid
   5 min/15 min/1 h, gegen einen Zufallsweg gleicher Schwankung geprüft):
   - **Wartezeit nach dem Verlassen der Range lohnt sich bei engen Ranges.** Die App wartet `waitSeconds` (Standard
     30 s) und rebalanced nicht, wenn der Preis vorher zurückkommt. 15 min statt 30 s senkt die Break-even-APR bei
     ±0,5 % um 31–39 %, bei ±1,5 % um 23–29 % (Zufallsweg nur −2…−17 %: der Rest ist echte Rückkehr des Preises nach
     dem Verlassen). Netto nahe der Gewinnschwelle in allen vier Coins und beiden Gebühren-Modellen besser als 30 s
     (auch mit Tageslimit 6); erst weit über der Gewinnschwelle (2× BE, Gebühren nach Volumen) gleich oder leicht
     schlechter. Länger als 15 min verliert dann zu viel Gebühren. **Dem Nutzer berichtet und gefragt** (Standard
     15 min für Ranges bis ±3,5 % oder „Wartezeit automatisch“). **Entscheidung (21.12.2026): „Nein daran Nix
     ändern“**: `DEFAULT_WAIT_SECONDS` bleibt 30, keine automatische Wartezeit, nicht wieder vorschlagen (er will
     schnelles Rebalancen). Je Position lässt sich die Wartezeit weiter von Hand einstellen.
   - **Enge Ranges brauchen enorme APR:** letzte 52 Tage Break-even ±0,5 % 3.700–7.100 %, ±1,5 % 1.100–2.000 %.
   - **Volatilitäts-Pause** (Position auflösen, solange die Schwankung weit über dem Mittel liegt): hängt am
     Gebühren-Modell, kein beständiges Plus, nicht gebaut.

### Auf dem Branch für 1.57.0 (21.12.2026 nachmittags, released in 1.57.0)

- **Pool-Wechsler über Chains** (Commits `c9eaf30`, `410b3f6`): Schalter „Auch auf anderen Chains“ im Formular
  (`SwitchBot.crossChain`, aus bis eingeschaltet; am Hinweis „Besserer Pool … auf einer anderen Chain“ jetzt auch „Von
  selbst umziehen“, öffnet das Formular mit dem Schalter an). `src/pool-switch.ts`: `chooseSwitch` (anderswo nur mit
  1,5× und `CROSS_MIN_POINTS` 10 über dem besten Pool der eigenen Chain, ab `CROSS_MIN_TVL_USD` 1 Mio. $, nur Chains
  aus `knownChainIds`), `moveTokenPairs` (über `sameAssetOf` aus `pools.ts`), `switchEconomics(…, bridgeUsd)`,
  `CROSS_BRIDGE_SHARE` 0,3 % als Schätzung. `betterPoolElsewhere(…, minPoints, chains)`. Bot-Runner: `crossRoute`
  (vor dem Auflösen: `Trader.poolInfo` auf der neuen Chain, Gas dort, Angebot je Token über `BotBridge.relay.quote`
  ohne Guthaben, dessen Gebühren in die Kosten), Phase `bridge` (`PoolMove.fromChainId/fromTokens/bridges/back`,
  `MoveBridge` in `bots.ts`): `sendMoveBridge` (ein Token je Durchlauf, `sending` mit Guthaben davor gespeichert,
  über `act` mit `urgent`, Fehler zählen nicht fürs Abschalten, nach `MOVE_BRIDGE_TRIES` 5 bleibt der Token auf der
  alten Chain), `settleMoveSend` (nach Neustart am Guthaben), `followMoveBridge` (Guthaben der neuen Chain, höchstens
  `expectedOut` × 1,02, sonst Relays Status, `refund`; nach 1 h eine Meldung), kommt nichts an: zurück in den alten
  Pool (`back`). `traderReserved` reserviert in der Phase `bridge`. Karte zeigt „mit Relay unterwegs“. Tests:
  `test/pool-switch.test.ts` +2, `test/bot-runner.test.ts` +3 (Umzug nach Arbitrum, Rückfall, verlorene Antwort und
  Erstattung; Fakes: `world.relayMoves`, `relayHolds`, `relayState`, `quotes`, `ARB_WETH`), App-Test prüft den
  Schalter im Formular (noch nicht gelaufen). README (Pool-Wechsler, Für Entwickler).
- **Relay drosselt schon seit 11.12.2026** (Antwort der API: „throttles … from December 11, 2026“, nach wenigen
  Angeboten HTTP 429): `RELAY_THROTTLE_AT` und Texte (Bridge-Hinweis, 429-Meldung, Optionen, README) korrigiert.
  `api.relay.link` ist jetzt in der Umgebung freigegeben.
- **Compound „Automatisch (nach Gas)“** (Commit `00aff33`, fertig in `c9a3917`, siehe Abschnitt 1.57.0 oben): `src/compound-timing.ts`
  (`compoundTarget` = √(2·Gas·Wert), `hoursToTarget`, `COMPOUND_AUTO_MIN_HOURS` 4), `Config.compoundAuto`
  (Rechner-Bot `AUTO_COMPOUND_STUNDEN=auto`), Rebalancer `compoundDue`: mit `compoundAuto` alle 5 min ein Blick
  (`COMPOUND_AUTO_LOOK_MS`), frühestens 4 h nach dem letzten Compound/Rebalance, fällig ab max(Ziel, 2 × Gas); ohne
  Preise der Plan aus `compoundHours`; `BotStatus.compound.auto/targetUsd/earnedUsd/next`; `compoundWorth` gibt
  `positionUsd`. **Offen:** `SlotSettings.compoundAuto` (settings.ts: `newSlot` an, einmalige Umstellung der
  Positionen mit dem alten Standard 24 h, Flag wie `waitDefault30`; `applySlotPatch` 'compoundHours' mit Wert
  'auto'; `slotConfig`), Engine-Log in `updatePosition`, Oberfläche (`COMPOUND_CHOICES` mit „automatisch (nach Gas)“
  in den Dialogen „Neue Position“ und „Einstellungen“, `compoundRow`: „automatisch: bei etwa X $ Erträgen (gerade Y
  $)“), Pool-Wechsler übernimmt `compoundAuto` (`settings` in `stepSwitch`), Unit-Tests (Regel im Rebalancer mit
  Fakes, `compound-timing`, settings), README (Auto-Compound, Tabelle der Variablen `AUTO_COMPOUND_STUNDEN`,
  `.env.example`). Feste Stunden bleiben wie bisher (Grenze 2 × Gas).

**F. Am Gerät prüfen (nur der Nutzer), aus 1.56.0:** an einer Position mit Hinweis „Besserer Pool“ „Von selbst umziehen“
(erst Testmodus: nach 24 h „Test: … umziehen“ im Verlauf des Bots), dann klein „Automatisch“: Auflösen und neue Position
im anderen Pool im Protokoll, Karte des Bots „ist umgezogen: neue Position #…“. **Aus 1.55.0:** „Range & APR“ einer Position: Netto-Zeile unter der Tabelle; „Automatisch“
wählen, beim nächsten Rebalance im Protokoll „Range automatisch: ±x % (netto …)“. **Aus 1.54.0:** auf Ink einen Pool im Bot eröffnen (vorher „execution error“);
eine enge Range (±0,5 %) beobachten: Protokoll „Gewünscht ±0,5 %, das Raster … ergibt …“ und „an den Rand des
geplanten Bereichs gewandert“; Tageslimit (Standard 6) bei engen Ranges höher stellen. Kommt der Fehler auf Ink wieder:
Foto der Meldung (sie nennt jetzt die Bedeutung).

**A. Entscheidungen und Material, nur der Nutzer:**
1. **Zeitplan des Fables-Spiegels** (seit 1.47.0 gefragt, keine Antwort): Läufe etwa alle 3–6 h statt alle 15 min
   (letzter gesehen 20.12.2026 10:55 UTC, alle erfolgreich). So lassen, oder ein externer Zeitgeber startet
   `workflow_dispatch` (braucht einen GitHub-Schlüssel mit Actions-Rechten, den nur der Nutzer anlegt, nie im Repo).
   Zeitpläne öffentlicher Repos stoppen nach 60 Tagen ohne Aktivität im Repo.
2. **Graue Token-Logos** (AAA1): ohne Foto ungeklärt.
3. **Fehler am Gerät** („Die App hat noch zu viele Fehler“): Fotos erbitten; ebenso ein Protokoll eines hängenden
   oder falschen Rebalance (siehe E1).
4. **„Die App soll wie meine neue Wallet-App werden“** (alt): Screenshots fehlen.
5. **Mehr Gewinn, gemessen, nicht gebaut** (nur mit Zustimmung): Zinsen auf freies Geld je Portfolio-Trader („Zinsen
   erlauben …“, ab 2021 etwa +30 Punkte), Risiko „Normal“ statt „Ruhig“ (Rückgang 42 statt 29 %), Hebel/Shorts auf
   Perps (Rückgänge um 60 %), RSI-Stimme nur für „Ruhig“.

**B. Fristen, nur der Nutzer:**
1. **Relay-Schlüssel vor dem 23.2.2027** (Drosselung von `/quote/v2` ab 9.1.2027): bei relay.link beantragen, unter
   Optionen → „Bridge (Relay)“ eintragen.
2. **Play Protect:** Konto in der Android Developer Console, Paketname und Zertifikat registrieren (README).

**C. Am Gerät prüfen, nur der Nutzer** (kein Release ab 1.31.0 am Gerät oder mit echtem Geld geprüft):
1. **Bots mit echtem Geld, klein:** neu **Funding-Carry** (erst Testmodus, dann z. B. 100 $ USDC auf HyperCore; auf
   app.hyperliquid.xyz prüfen: Spot UBTC/UETH/HYPE und Short gleich groß, Stop über dem Kurs), Sparplan,
   Portfolio-Trader Spot und Perps, Zins-Optimierer, Ernte-Bot, Positions-Schutz, Verhalten ohne Netz.
2. **Positionen der neueren DEXe:** neu PancakeSwap auf der Robinhood Chain, Pharaoh mit PHAR-APR an der Karte;
   Fables, Alandale, Supernova, Hybra, KittenSwap, Nest, PancakeSwap-Farm, Blackhole/Thena, QuickSwap/Camelot, V4.
3. **Solana:** Orca/Raydium/Meteora, xStocks, Solana-Wallet für Seiten, Jupiter.
4. **HyperCore:** Bridge, Spot ↔ Perps, große Blöcke.
5. **iPhone-Web-App:** Updates, Leiste, WalletConnect, Fables-Suche, Bildschirm an.

**D. Technisch offen, ohne eigenen Auftrag:**
1. **Farmen:** Thenas Pools ohne Farm (eigener Deployer), Farming-Rewards von QuickSwap/Camelot (holt der Bot nicht ab),
   weitere Algebra-Integral-DEXe, Trader Joe (Liquidity Book). (Bonus-Rewards zählen seit dem Branch in der APR.)
2. **Pharaoh:** Pool im Pool-Finder über die Adresse statt nur über das Paar (`findPool`).
3. **Uniswap V4:** Positionssuche über einen Indexer, V4-Pools mit Hook im Pool-Finder.
4. **Fork-Prüfungen:** Vaults auf Ethereum (`FORK_CHAIN=1 npm run fork:vaults` hing in dieser Session beim ersten
   Tausch über publicnode, nach 7 min abgebrochen; erneut versuchen, ggf. mit `FORK_URL`); OP siehe unten; Merkl gegen
   den echten Distributor; Perps und Carry nur gegen eine nachgespielte Börse.
5. **Browser:** ob die App `evmUserModify` für ramses.xyz signiert, ist ungeprüft.
6. **Portfolio-Trader:** Funding als Entscheidung erst mit Daten über mehr Jahre.
7. **Weitere Chains** (Linea, Scroll …): brauchen ihre RPCs in der Umgebung.
8. **Fables staked APR in der Web-App:** www.fables.fi erlaubt kein CORS; die Web-App zeigt weiter DefiLlamas Wert
   (Android und Rechner-Bot nehmen `/api/staked-apr`).
9. **Setup-Skript der Umgebung** speichern (Skript `setup/tools.sh` aus dem Scratchpad, vorher in einer frischen
   Umgebung durchlaufen lassen).

**Bewusst so (geprüft, kein Auftrag):** Meteora-Abziehen ohne Mindestbeträge an der Chain: `remove_liquidity_by_range2`
kennt keine, ein Tausch durch die Bins zwischen Simulation und Ausführung wandelt zum Preis des Bins um (wertgleich,
die Gebühr geht an die LPs), der folgende Tausch des Bots hat seine Slippage-Grenze; kein Zusatz nötig. Web-App ohne
LUTE (Alandale ohne CORS); Hydrex, Alien Base, Arrowfarm, Metric nicht eingebaut; Arbitrage/MEV, Sniping,
Copy-Trading nicht (README).

### 1.56.0 (released 21.12.2026 morgens, Branch `claude/laughing-franklin-p5mzi5`, versionCode 84): Pool-Wechsler

Inhalt: G3. Neue Bot-Art `switch` („Pool-Wechsler“): `src/pool-switch.ts` (`switchCandidate` über `betterPool` mit neuem
Parameter `minPoints`, `switchEconomics`: Mehrertrag eines Monats ≥ 3 × (Gas `SWITCH_GAS` 1,5 Mio. + halber Wert ×
(Gebühr + 0,05 %)), `switchHeld` 24 h, `moveAmounts`), `SwitchBot`/`PoolMove`/`MoveTarget` und `BotState.move` in
`src/bots.ts`, im Bot-Runner `stepSwitch` (alle 30 min, wartet in der Mindest-Stakezeit und bei offenen Aufträgen),
`continueMove` (Phase exit: wartet auf das Ende, liest `EngineStatus.ended[].paid`), `createMoved` (Phase create:
`Trader.poolInfo`/`planCreate`/`create`, `Engine.addPosition`, `updatePosition` mit den Einstellungen der alten
Position, Range „wie beim Start“ → manuell mit der alten Breite; nach dem Mint wirft nichts mehr; fehlen die Token
(`MoveGone`), keine zweite Position), `retarget` (Schutz und Wechsler folgen der neuen Position), Reservierung in
`traderReserved`, Positions-Schutz wartet während eines Umzugs (`moving`). Rebalancer: `exited.paid` (`paidTokens`),
Engine: `EndedPosition.paid`. Oberfläche: Vorlage, Formular (Position, Vorsprung, „Jetzt besser: …“), Karte, „Passt zu
dir“, am Hinweis „Besserer Pool“ Knopf „Von selbst umziehen“ (`.pool-hint-switch`; nicht „Automatisch …“, das stieß im
App-Test mit dem Modus-Knopf „Automatisch“ zusammen). Nur für Tests: `ContractSettings.switchHoldSeconds`; auf der
Test-Chain zählt das WETH der Chain als Preis des Gas-Coins (`gasUsd(…, priced)`). README („Pool-Wechsler“, Tabelle,
Für Entwickler).
**Tests:** `npm test` 545 (neu `test/pool-switch.test.ts` 4, drei Abläufe in `test/bot-runner.test.ts`), `tsc`,
`npm run e2e` ganz grün (Szenario X prüft jetzt `exited.paid` = Änderung des Wallets), `npm run test:app` ganz grün
192 ✔ („26133 in 2125 Multicall3-Anfragen, 455 einzeln“; neu: echter Umzug der ersten Position #6 Aero CL100 → #11 Aero
CL50 auf der lokalen Chain, gestaked, alte Einstellungen, Screenshots `38m-pool-wechsler`, `38n-pool-wechsler-umgezogen`;
danach stellt der Test die neue Position auf „Nur beobachten“, sonst rebalanced sie bei den Kursbewegungen des
Lern-Traders, und `stateKey` zeigt auf den neuen Slot), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit
`-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.856.803 Bytes). Nicht am
Gerät, nicht mit echtem Geld.

### 1.55.0 (released 20.12.2026 nachts, Branch `claude/laughing-franklin-p5mzi5`, versionCode 83): Range-Optimierer

Inhalt: G1 oben (Netto-Zeile unter „Range & APR“, Range-Wahl „Automatisch“ in den Dialogen „Range & APR“ und „Neue
Position“, `RANGE_BREITE_PROZENT=auto` im Rechner-Bot), README („Welche Breite lohnt sich?“, Für Entwickler).
**Tests:** `npm test` 538, `tsc`, `npm run e2e` ganz grün mit neuem Szenario **O** (ruhig σ 5 % → ±0,5 %, wild σ 300 % →
±1,5 %, ohne Schwankung → Breite vom Start; vorher fand der Test ohne 10 min Tape keine Gebühren-APR, dann nimmt der Bot
die Start-Breite: so gewollt), `npm run test:app` ganz grün 190 ✔ („25925 in 2065 Multicall3-Anfragen, 420 einzeln“;
neu: Dialog „Automatisch“, Netto-Zeile „jetzt wäre es ±20 %“ bei σ 140 % der Test-Kerzen, Zeile markiert, Screenshot
`3a-range-automatisch`), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0
Lint-Hinweise, signiert, Zertifikat geprüft (APK 2.851.247 Bytes). Nicht am Gerät, nicht mit echtem Geld.

### 1.54.0 (released 20.12.2026 nachts, Branch `claude/laughing-franklin-p5mzi5`, versionCode 82)

**Neu in der Session nach dem zehnten Stand** (Commits `dc0ebaa`, `93c9942`, `94d9c41`, `2678493`):
- **„execution error“ auf Ink** (Meldung des Nutzers, einmal auch Ethereum): Die öffentliche RPC von Ink verteilt auf
  mehrere Nodes, `eth_blockNumber` ging in 25 Anfragen einmal zurück. Nach einer Freigabe sah eine Node einen Block
  zurück sie noch nicht: Schätzung/Simulation „execution reverted: STF“. Nachgestellt mit `FORK_LAG=1` in
  `e2e/fork-anlegen.ts` (Proxy vor anvil, ein Drittel der Antworten vom Block davor): 1.53.0 scheitert genau so, 1.54.0
  läuft durch (Aero WETH/USDC CL100 und Uniswap V4 auf Ink, 33 alte Antworten). Lösung in `PostRpcProvider`
  (`ownTxBlock` aus `SendLock.readTag`): `afterOwnTx`, `untilNodeKnows`, Bündel mit `getBlockNumber()` (Einzelheiten
  README „Für Entwickler“, „Nodes, die hinterherhängen“). `revertMeaning` (`src/chain.ts`) in `shortError` und
  `describeError`; leerer Pool: eigene Meldung (`activeLiquidity` im Trader; Uniswap V3 WETH/USDC auf Ink ist leer).
  Neu im Fork-Test: Ink mit Aero und Uniswap V4 (`FORK_STABLE`), V4 darf bis 1 % übrig lassen.
- **Enge Ranges:** `rangeFromPercent` mit `RANGE_EDGE_SHARE` 0,2, `gridRangeNote`, `driftedToEdge`/`recentres`,
  `CreatePlan.rangePercent` → `wantedRange` im Dialog „Neue Position“; e2e-Szenario **N** (±0,5 % auf CL100, Preis
  nach dem Tausch 5 Ticks unter die obere Grenze geschoben: Bereich neu gelegt, 95 Ticks Abstand).
- **Tempo:** `DEFAULT_WAIT_SECONDS` 30 (Positionen mit 60 s einmal umgestellt, `waitDefault30`), Rechner-Bot 30 s,
  `receiptPause` (0,4 s, dann doppelt bis `pollMs`), Gebühren/Nonce parallel, Meldung zum Tageslimit bei engen Ranges.
- **Tests für das Release:** `npm test` 530 ✔, `tsc`, `npm run e2e` (Aero, mit N) ganz grün, `npm run test:app`
  ganz grün 188 ✔ („25941 in 2075 Multicall3-Anfragen, 421 einzeln“, Stand `94d9c41`), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
  Zertifikat geprüft (APK 2.849.287 Bytes). Fork Ink mit `FORK_LAG=1` grün. Nicht am Gerät, nicht mit echtem Geld.

**Davor schon auf dem Branch (Stand des zehnten Stands, jetzt in 1.54.0):**

Erledigt aus der Liste „nach 1.53.0“: D1, D2, D3, D4, D5 (bewusst so), D6 teilweise (Bonus), D7, D9, D10 teilweise.
- **Reward-Tausch in zwei Schritten** (D1, `src/rebalancer.ts`): Ohne direkten Pool vom Reward zu token0/token1 (oder
  mit 5 % mehr, `REWARD_HUB_EDGE`) tauscht `stepSwapReward` über WETH oder einen Stablecoin der Chain
  (`hubRewardRoute`, `RebalancerOptions.rewardHubs`, `RebalanceState.rewardHub/rewardHubAmount`, „(1. Schritt)“ /
  „(2. Schritt)“ im Protokoll, nicht für V4). e2e Szenario **H** in `e2e/lokaler-test.ts` (AERO nur mit AERO/USDC-Pool,
  Pool WETH/TKN: 36 AERO → USDC → WETH, Freigaben 0, Rest = Wallet-Änderung).
- **Solana-Transaktionen Version 1** (D2, `src/solana/tx.ts`): Präfix 0x81, Kopf, u32-Konfigmaske (Priority-Fee u64,
  CU-Limit, geladene Konten, Heap), Instruktionsköpfe, Signaturen hinter der Nachricht; `messageFee` zählt die
  Priority-Fee. Test mit zwei echten Meteora-Transaktionen (`test/fixtures/solana-v1-tx.json`). Jupiter liefert am
  20.12.2026 weiter Version 0.
- **`e2e:solana`** (D3) grün: 69 ✔ und Meteora-Positionen 7 ✔ (`e2e/solana-meteora-positions-test.ts` schiebt den
  Preis jetzt in einer Schleife aus der Range, der frische Schnappschuss hatte mehr Liquidität).
- **Fables:** „APR live“ gestakter Positionen aus `www.fables.fi/api/staked-apr?week=<epoch−1>&v=3` (abgerechnete
  Woche, `Engine.fablesStakedApr`, je Epoche gemerkt, nicht in der Web-App), sonst DefiLlama.
- **Pharaoh/Ramses** (D7): APR an der Position zählt die PHAR/RAM (`PositionRewards.rewardRate`, `positionRewardRates`
  im Rebalancer, geteilt durch die Liquidität am Preis wie die Gebühren); Startzeile „PHAR-Rewards (an der Position)“.
  `npm run e2e:pharaoh-fork` prüft das jetzt: neue Position ±1,5 % WAVAX/USDC 197 % PHAR-APR.
- **PancakeSwap V3 auf der Robinhood Chain** (D9): dieselben Verträge wie auf Base (an der Chain geprüft: Factory,
  Deployer, Position-Manager, SwapRouter; 920 Positionen), kein QuoterV2: `scripts/quoter/SwapQuoter.sol` beantwortet
  jetzt auch `pancakeV3SwapCallback` (Code in `src/swap-quoter.ts` neu, mit solc 0.7.6 reproduzierbar), `PANCAKE_V3_ADAPTER.quote`
  nimmt ihn bei `SWAP_QUOTER_ADDRESS`. `e2e:pancake` und `e2e:uniswap`: eigener Quoter = QuoterV2 in beiden Richtungen.
  `FORK_CHAIN=4663 FORK_DEXES=pancake-v3 FORK_DEAL=1 npm run fork:anlegen`: Position WETH/USDG 0,05 % mit 10 USDG (der
  Pool ist dünn; `targets[].amount` neu), Rest 0,10 USDG.
- **Farm-Bonus in der APR** (D6): `farmRates` rechnet den Bonus-Token (Thena: WBNB) mit seinem Dollarwert in die
  Reward-Rate ein (`bonusCounted`); ohne Preis bleibt der Hinweis. Ungetestet mit Bonus > 0 (Thenas Bonus ist gerade 0).
- **Neuer Bot „Funding-Carry“** (`src/trading/carry.ts`, `src/app/carry-ui.ts`, `stepCarry`/`realCarry`/`paperCarry`
  in `bot-runner.ts`, `CarryBot`/`CarryBook` in `bots.ts`): Coin im Spot-Konto von HyperCore (UBTC, UETH, USOL, HYPE) und
  der Perp gleich groß short; Wahl nach dem Funding der letzten 21 Tage (`fundingHistory`, Seiten zu 500 Stunden),
  Wechsel ab 4 Punkten aufs Kapital, Hebel 1× oder 2× (2× gemessen am besten), Ausgleich nach 25 % (1×: 40 %) Bewegung,
  Stop des Shorts 35 % (60 %) über dem Ausgleichskurs, vor der Liquidation; Short weg → Coin verkauft; Spot scheitert →
  Short sofort zurück; eigene Coins des Nutzers bleiben außen vor (Buch über `book.size`); Coins mit fremder
  Perps-Position ausgelassen; `book.opening` übernimmt einen Short, dessen Antwort verloren ging. Messung (Scratchpad,
  nicht im Repo): Juni 2023 bis Dez. 2026 Wahl BTC/ETH/HYPE/SOL 2× 13,4 % im Jahr (2023 15,0, 2024 19,5, 2025 14,6, 2026
  5,6), Rückgang unter 1 %; immer BTC 9,8 %, ETH 9,6 %, HYPE 12,2 %; 3× einmal liquidiert. README-Abschnitt
  „Funding-Carry“. „Passt zu dir“ empfiehlt ihn bei untätigem USDC auf HyperCore (`HyperCoreView.usdcFree`).
- **Bots durchgesehen, behoben:** Lern-Trader kaufte nach einem unklaren Kauf (App beendet, keine Bestätigung) in
  derselben Kerze ein zweites Mal (`settleInFlight`); Portfolio-Trader ebenso: `BotInFlight.buy` merkt das Guthaben des
  Coins vor dem Tausch, ein durchgegangener Kauf kommt ins Buch statt doppelt.
- **Fork-Test Vaults:** `e2e/fork-vaults.ts` hatte für OP eine falsche Prüfsumme der USDC-Adresse; die Prüfung „als ETH
  zurück“ las mit `provider.getBalance` den 250-ms-Cache von ethers (kein Fehler der App: `eth_getBalance` zeigte die
  ausgezahlten ETH, nachgestellt mit einem eigenen Fork-Skript), jetzt roh. OP: Morpho Re7WETH Einzahlen, Teil- und
  Komplett-Abheben samt Umwandeln in ETH gingen durch (Transaktionen bestätigt); ein ganzer Lauf mit der neuen Prüfung
  steht aus (der letzte Versuch fand über mainnet.optimism.io keinen Weg ETH → USDC, wohl der RPC; erneut starten).
  Auf OP fand der Test nur einen einzahlbaren Vault (Morpho Re7WETH); `mindestens drei Vaults gehen` gilt dort mit
  `Math.min(3, chosen.length)`.
- **Tests:** `npm test` 519 ✔ (neu `test/carry.test.ts`, `test/solana-v1.test.ts`, Carry- und Kauf-Tests in
  `test/bot-runner.test.ts`), `tsc`, `npm run e2e` (Aero, mit H) ✔, `e2e:solana` ✔, `e2e:pancake`/`e2e:uniswap` ✔,
  `e2e:pharaoh-fork` ✔, `fork:anlegen` Robinhood/PancakeSwap ✔, `npm run test:app` 188 ✔ (siehe E2; der Web-Bau lehnt
  `.at()` ab, einmal hineingeraten, behoben). Nicht gelaufen: `test:web`, Android-Build. Nicht am Gerät, nicht mit
  echtem Geld.

### 1.53.0 (released 20.12.2026 nachmittags, Branch `claude/magical-bell-4kg8ix`, versionCode 81): Bots ohne Hänger, paralleler Branch

- **Merge von `claude/bold-dirac-3hmh3t`** in 1.52.0 (Commit `370e6f9`; Konflikt nur in CLAUDE.md, Code automatisch):
  Solana-Rewards in die Token des Paars, Meteora-Suche über die Transaktionen, Portfolio-Trader überarbeitet,
  Compound mit Rewards in einem Token, Bots ohne Netz nicht mehr aus, Gas-Wächter und Ernte-Bot je Chain, Bots, die
  ein Durchlauf ausließ, zuerst (Einzelheiten im Abschnitt „Parallel: Branch `claude/bold-dirac-3hmh3t`“ unten).
  README: deren „ab 1.52.0“ auf „ab 1.53.0“ gesetzt.
- **Gefunden und behoben** (`src/app/bot-runner.ts`):
  - Stop-Loss/Trailing-Stop warteten auf das Tageslimit (`limited: true`, `cutToRoom`): jetzt `cutToAction` (nur
    „Höchstens je Aktion“) und `limited: false`.
  - **Rest des Tageslimits:** `cutToRoom` schneidet auf 99,9 % des Platzes; der Rest (bei 1.000 $ genau 1 $) wurde
    im nächsten Durchlauf zu einem Schnitt unter `MIN_ACTION_USD`, und die Kurs-Order endete mit „Beendet: kein …
    mehr im Wallet“ (andere Bots: Mini-Tausch von wenigen Dollar). Jetzt `cutTo`: Platz unter `ROOM_STUB_SHARE`
    (1 % des Limits je Aktion) oder ein Schnitt unter 1 $ → `undefined` (wartet auf morgen).
  - Zins-Optimierer: Wechsel scheiterte immer an „Höchstbetrag je Aktion“, sobald mehr geparkt war → Wechsel mit
    `limited: false`, freies Geld nur bis `cutToRoom` (`idleAlong`). `rememberVault` setzte `betterId`/`betterSince`
    bei jeder Einzahlung zurück (neues Geld im Wallet verhinderte jeden Wechsel) → nur bei einem anderen Vault.
  - Sparplan „Mehr bei Rücksetzern“: ohne Geld für das 1,5-Fache jetzt der normale Betrag (`base`), `dcaFunds` zählt
    den Rücksetzer nur nach unten.
  - Perps: `perpsStops` löschte den alten Stop vor dem Setzen des neuen → jetzt erst setzen, dann löschen
    (`place[].old`); nicht gelöschte bleiben in `book.stopOids` und gehen beim nächsten Blick.
  - Ernte-Bot: ein Reward, dessen Tausch immer wieder scheitert, bleibt nach `MAX_SWAP_TRIES` im Wallet.
- **Meteora-Suche** (`src/app/solana-positions.ts`, `src/solana/rpc.ts`): blättert bei mehr als 1.000 Transaktionen
  zurück (`MeteoraSearchState.older`/`olderUntil`, `METEORA_SIGNATURE_PAGE`), auch über eine Lücke von mehr als einer
  Seite zwischen zwei Suchen; `signatures` gibt fehlgeschlagene mit `failed` zurück (volle Seite nach Zählung des
  Knotens).
- Texte: `BOT_GUIDES` (Kurs-Order, Zins-Optimierer), README (Regeln der Bots, Tabelle, Perps, Für Entwickler).
- **Tests:** `npm test` 505 (neu in `test/bot-runner.test.ts`: Gas-Wächter mit einer kaputten Chain, Ernte-Bot mit
  Merkl-Fehler auf einer Chain bzw. allen, Stop-Loss ohne Tageslimit und Gewinnmitnahme mit Rest des Limits,
  Sparplan im Rücksetzer, Zins-Optimierer-Wechsel über dem Limit je Aktion, Stop wird nicht gelöscht, wenn der neue
  abgelehnt wird (scheitert mit dem alten Code); in `test/solana-positions.test.ts`: Suche über 2.500 Transaktionen
  und eine Lücke), `tsc`, `npm run test:app` ganz grün 186 ✔ auf dem Stand des Merges („24166 in 1778
  Multicall3-Anfragen, 673 einzeln“) und mit den Bot-Korrekturen („24303 in 1797 Multicall3-Anfragen, 676 einzeln“;
  ohne die Meteora-Seiten, die die App im Test nicht berühren: der Mock antwortet mit []), `npm run test:web` 14 ✔,
  aus einer sauberen `git worktree` von `8e83695`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`:
  0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.835.139 Bytes). Nicht gelaufen: `e2e:solana`
  (siehe oben). Nicht am Gerät, nicht mit echtem Geld.

### Übergabe (20.12.2026 nachmittags, achter Stand)

**Letzter Auftrag** (Session auf `claude/laughing-clarke-f301g2`, Keystore im Scratchpad dieser Session): **„Weiter mit
Übergabe und alles offen ist der Reihe nach abarbeiten / Bei sparplan Erinnerungen vor der Ausführung und Hinweis auf
nicht genug Guthaben / Die bots müssen optimiert werden besonders der Portfolio bot / Das goal ist die maximale
Gewinnerzielung“**, mittendrin **„Genaue Datenanzeige auf die Minute wann die Lastschrift für den sparplan erfolgt /
Jetzt beginnt der feinschliff für alles“**. Released: **1.52.0** (Abschnitt unten).

**Offen, nur mit dem Nutzer** (unverändert aus dem siebten Stand): graue Token-Logos (Foto), Zeitplan des
Fables-Spiegels (Entscheidung), am Gerät prüfen (Liste „Als Nächstes“, zuerst 1.52.0), Fristen (Relay-Schlüssel vor
dem 23.2.2027, Play Protect).

**Weitere Ideen für mehr Gewinn (gemessen, nicht gebaut):** Zinsen auf freies Geld bringen im Rückblick ab Juni 2021
gut +30 Punkte (9 Coins „Ruhig“ +126 % statt +93 %), brauchen aber die Zustimmung des Nutzers („Zinsen erlauben …“ auf
der Karte, so gewollt seit 1.30.1). Hebel und Shorts auf Perps bringen im Rückblick mehr, mit Rückgängen um 60 %.
„Normal“ statt „Ruhig“ bringt seit Regel 3 meist mehr (9 Coins ab 2021 +117 % statt +93 %) bei 42 % statt 29 % Rückgang.

### 1.52.0 (released 20.12.2026 nachmittags, Branch `claude/laughing-clarke-f301g2`, versionCode 80): Sparplan-Termine, Regel 3

- **Sparplan, Termin auf die Minute:** Karte `.bots-dca-next` (`dcaPlanBlock` in `bots-ui.ts`): „Nächste Abbuchung“
  (im Testmodus „Nächster Testkauf …“, mit „Vorher fragen“ „… nach deiner Bestätigung“) mit Wochentag, Datum, Uhrzeit
  (`exactWhenText`: „Mo., 21.12.2026, 09:00 Uhr“), Betrag mit Dollar, `countdownText` („in 18 Std. 42 Min.“), die drei
  Termine danach (`dcaTurns`), das freie Guthaben und die Erinnerung. Formular: „Erster Kauf“ (Sofort / Zu einem Termin)
  bzw. „Nächster Kauf“ (Wie geplant / Zu einem Termin), `datetime-local` → `DcaBot.startAt` (`startAtOf`: nicht in der
  Vergangenheit, höchstens ein Jahr voraus); `add`/`update` setzen `nextAt`. **Geändert:** Eine Änderung von Betrag,
  Modus, Abstand, Erinnerung lässt den Termin stehen (vorher begann der Plan neu und kaufte beim nächsten Blick).
  `nextSchedule` hält bei ganzen Tagen die Uhrzeit über die Sommerzeit (`addLocalDays`).
- **Erinnerung und zu wenig Guthaben:** `DcaBot.remindHours` (Auswahl Keine/1/3/12 h/1/3 Tage, kürzer als der Abstand;
  ohne Wahl `defaultRemindHours`: täglich und länger 12 h, 12 h → 3 h, 4 h → 1 h, stündlich keine, gilt auch für
  ältere Sparpläne). `watchDcaFunds` liest beim Warten `spendable` (`BotState.funds`, `DcaFunds`: frei, je Kauf mit
  Rücksetzer-Faktor und Limit je Aktion, `covers`), im Tag vor dem Kauf alle 3 h, bei Mangel alle 30 min
  (`dcaNextLook` in `wanted()`). `dcaNotice`: Erinnerung zur Zeit (`remindedFor`), fehlendes Geld bis 24 h vorher, auch
  ohne Erinnerung, höchstens alle 12 h (`shortToldFor`/`shortToldAt`); der ausgelassene Kauf meldet sich nur, wenn die
  Warnung über 12 h her ist. Nicht im Testmodus. Übersicht: `.bots-short-notice` (`BotsView.shortPlans`), Punkt am
  Reiter Bots. Formular: `.bots-dca-cover` („Im Wallet: … reicht für n Käufe“).
- **Portfolio-Trader Regel 3** (`PORTFOLIO_RULE` 3): `TREND_DAYS` 40/80/160, `TREND_BAND` 0,02 (`trendSides`). Messung
  (Skripte nur im Scratchpad, Simulator gegen `reviewPortfolio` auf die Stelle genau geprüft): Gitter über Band,
  Prüfabstand, Schwelle, Längen, Vol-Ziel, Deckel, Anteile, Potenz, Steigung, Marktlage auf 3 Coin-Gruppen × 2 Hälften
  × 2 Risiken, dann je Kalenderjahr und auf 24 zufälligen 8er-Gruppen aus 20 Coins, mit 0,1/0,3/0,5 % Kosten. Robust:
  Schwelle 1,5–2,5 % und Längen um 35–45/70–90/140–180; gewählt die Mitte (in jedem Jahr und jeder Kostenstufe
  positiv). Ergebnis mit dem App-Code: alle 18 Rückblicke besser (README). Zusatz-Werkzeuge schlagen auch die neue Regel
  nicht beständig (bleiben Anzeige). Bestehende Bots: Notiz „Neue Regel: Durchschnitte von 40, 80 und 160 Tagen …“.
- **Sparplan „Mehr bei Rücksetzern“ nachgerechnet:** im Mittel 1–2,5 % günstigerer Durchschnittskurs (BTC, ETH, SOL,
  BNB, LINK, AVAX, 2021–2025, täglich/wöchentlich), nur in sehr steilen Anstiegen teurer; bleibt, Text nennt es.
- **Perps:** verschwundene/kleinere Positionen zum echten Ausführungspreis gebucht (`userFillsByTime`, `closedByFills`,
  `book.perpsSeenAt`), siehe README. **Übersicht:** Liste „In Positionen“ der Wallet-Karte entfernt (doppelt), dafür
  Token-Mengen in der Positionskarte (`.summary-amounts`). Text „USDC für … liegt ohne Zinsen“ statt „… $ USDC liegen
  untätig“.
- **Tests:** `npm test` 489 (neu: Erinnerung, Warnung, `dcaNextLook`, Sommerzeit in `test/bots.test.ts`; Erinnerung,
  Warnung, Termin bleibt in `test/bot-runner.test.ts`; Fills in `test/hyperliquid-perps.test.ts`), `tsc`, `npm run
  test:app` ganz grün 186 ✔ („24287 in 1795 Multicall3-Anfragen, 668 einzeln“; neu: Karte „Nächste Abbuchung“ mit Datum,
  Uhrzeit, Countdown, „Danach“, freiem Guthaben, Erinnerung; Termin im Formular auf die Minute, Screenshots
  `33-sparplan-gekauft`, `33a-sparplan-termin`; die Seite läuft in Europe/Berlin, Node in UTC: Zeiten im Test über
  `page.evaluate` rechnen), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0
  Lint-Hinweise, signiert, Zertifikat geprüft (APK 2.829.055 Bytes). Nicht am Gerät, nicht mit echtem Geld.
- **Gemessen nach dem Release** (Auftrag „Portfolio bot und trader lern bot muss immer weiter dazulernen … von jeder
  Marktsituation“; Skripte nur im Scratchpad): (1) Portfolio-Trader, Hedge/„Follow the leader“ über 8 Varianten der Regel
  (Längen 20…50, Schwelle 2/4 %, Marktlage, Potenz, Steigung), auch je Marktlage (BTC-Trend × Schwankung): in 0–7 von 18
  Rückblicken besser, im Mittel 2 bis 16 Punkte schlechter; nur mit Vorsprung ab 10 % Log-Rendite wechseln: fast nie
  ausgelöst, gleich der Regel. (2) Lern-Trader mit Bewertung je Marktlage (Trend × Schwankung des Coins, 31 Coins,
  Tageskerzen): Mittel −18,3 % bzw. −10,1 %, Median −14,8 % bzw. −22,7 % statt −16,9 %/−12,9 %; nichts Beständiges,
  nicht eingebaut.

### Parallel: Branch `claude/bold-dirac-3hmh3t` (20.12.2026 mittags, in 1.53.0 zusammengeführt)

### Übergabe (20.12.2026 mittags, Branch `claude/bold-dirac-3hmh3t`, parallel zum achten Stand; erledigt in 1.53.0)

**Zwei Sessions parallel:** `claude/fervent-wright-o6okqu` hat 1.49.0 (APR je Range auf Solana), 1.50.0 (Perps mit
Hebel) und 1.51.0 (Schwachstellen der Bots) released. Die Arbeit dieses Branches (unten „fünfter Stand“, vorher als
1.49.0 geplant: Solana-Rewards, Meteora-Suche, Portfolio-Fixes, Compound-Fix) ist mit main zusammengeführt (Konflikte
in `bots.ts`, `bot-runner.ts`, `portfolio-ui.ts`, `solana-positions.ts`, README, CLAUDE.md gelöst; `act` nimmt die Regel
von 1.51.0: nur `limited` gegen `limitProblem`). Sie kommt als **1.52.0** (versionCode 80).

**Letzter Auftrag:** „Weiter geht's / Die bots müssen weiter verbessert werden / Die App hat noch zu viele Fehler“
(ohne Einzelheiten; welche Fehler der Nutzer am Gerät sieht, ist unbekannt: Fotos erbitten), danach **„Alles sichern
und Übergabe mit offen Punkten aktualisieren“** (dieser Stand). Nichts released.

**Gebaut in dieser Session (nach dem Merge, Commit nach `3833669`):**
- **Ohne Netz kein Abschalten mehr:** Vorher schaltete sich jeder Bot nach 5 Fehlern in Folge ab (5/15/60/240 min,
  also nach gut 5 h ohne Netz, z. B. nachts im Flugmodus), auch der Positions-Schutz. Jetzt prüft `runBot` bei einem
  Fehler `noConnection` (`BotNoAnswer`, `isNoAnswer` aus `src/chain.ts`, sonst `eth_blockNumber` der Chain des Bots mit
  15 s Frist): ohne Antwort `offline()` statt `failed()`: zählt nicht als Fehler, neuer Versuch nach 2/5/10 min
  (`OFFLINE_RETRY_MS`), Karte „Keine Verbindung (seit …)“, nach 1 h eine Meldung (`OFFLINE_TELL_MS`), „Verbindung
  wieder da“ (`online()`). `BotState.offlineSince/offlineTries/offlineTold`. `apiJson` (Hyperliquid, Kerzen) wirft bei
  HTTP 0/429/5xx `BotNoAnswer`. Test „looks without an answer of the network never switch a bot off …“.
- **Lange Listen:** Bots, die ein Durchlauf wegen `RUN_BUDGET_MS` nicht mehr erreichte, kommen im nächsten zuerst
  (`leftOut`).
- **Gas-Wächter und Ernte-Bot je Chain getrennt:** Ein Fehler auf einer Chain (kein Weg, Knoten weg, Merkl antwortet
  nicht) hielt vorher alle Chains an und zählte zum Abschalten. Jetzt Notiz je Chain, Fehler nur, wenn keine Chain
  ging; wurde schon etwas gesendet (`planRuns`), wie bisher. Merkl: HTTP 0/429/5xx und unlesbares JSON sind
  `BotNoAnswer`.
- Geprüft: `tsc`, `npm test` 493. **Nicht geprüft:** Unit-Tests für die Trennung je Chain (Gas, Ernte) fehlen noch;
  `npm run test:app` auf dem Stand des Merges (`3833669`, vor diesen Änderungen) ganz grün 186 ✔ („24625 in 1700
  Multicall3-Anfragen, 662 einzeln“).

**Offen, der Reihe nach:**
1. Unit-Tests: Gas-Wächter mit zwei Chains (eine ohne Weg, die andere kauft nach), Ernte-Bot mit Merkl-Fehler auf
   einer Chain.
2. `npm run build:web` und `npm run test:app` auf dem Endstand (mit den Änderungen dieser Session) ganz grün; `npm run test:web`.
3. Weitere Fehlersuche in den Bots (gelesen: Lauf, Sparplan, Kurs-Order, Positions-Schutz, Gas, Zins-Optimierer,
   Ernte, Perps-Schritt; noch nicht: `swapRewards`, Lern-Trader `stepTrader`/`traderTrade`, `perpsTrade`/`perpsStops`,
   `settleInFlight`). Ideen, nicht gebaut: Sparplan mit „Mehr bei Rücksetzern“ lässt den ganzen Kauf aus, wenn das
   Wallet nur den normalen Betrag hat (könnte dann den normalen kaufen); Stop-Loss/Trailing der Kurs-Order warten auf
   das Tageslimit (`limited: true`), ein großer Stop kann so Tage brauchen; Wechsel des Zins-Optimierers scheitert
   dauerhaft am „Höchstbetrag je Aktion“, wenn mehr geparkt ist (Karte sagt es, er wechselt nie).
4. Fehlersuche in der Oberfläche: Screenshots des App-Tests (`dist/screenshots`) auf Fehler durchsehen; den Nutzer
   um Fotos der Fehler bitten, die er sieht.
5. Release **1.52.0** (versionCode 80; `android/app/build.gradle` steht noch auf 79/1.51.0 von main) nach dem Ablauf
   unten, README „Ab 1.52.0“ um die Punkte dieser Session ergänzen.
6. Weiter offen aus den Abschnitten unten: graue Token-Logos (Foto), Zeitplan des Fables-Spiegels, Prüfung am Gerät,
   Fristen (Relay-Schlüssel vor dem 23.2.2027, Play Protect).

**Umgebung:** Keystore dieser Session im Scratchpad (`keys/`), in einer neuen Session weg (für ein Release wieder vom
Nutzer). `/opt/conan-tools` war da.

### Übergabe (20.12.2026, fünfter Stand)

**Letzter Auftrag** (nach der Frage, ob 1.49.0 released werden soll; keine Antwort darauf): **„Sind wirklich alle apr
etc richtig? / Bitte alles auf Funktionalität prüfen bevor neue Features dazukommen / Den Portfolio bot komplett auf
Vordermann bringen“**. Umgesetzt (Commits `c3f8e7b`, `30bafcc`, `32f910b` und folgende, alles in 1.49.0, Abschnitt
„1.49.0“ unten):
- **Portfolio-Trader** überarbeitet. Gefundene Fehler: Der Not-Stopp war nach 24 Aktionen am Tag blockiert. Ein
  einziger Coin mit Fehler hielt den ganzen Bot an. Die Karte meldete „fehlt Gas“, wenn eine Chain nicht prüfbar war.
  Von Hand verkaufte Coins galten als freies Geld. Der Rückblick kaufte Coins mit kleinem Ziel, der Bot nicht.
  Hyperliquid drosselt den ersten Rückblick bei vielen Coins (HTTP 429).
- **APR geprüft** (nur lesen, gegen DefiLlama und die Verträge): Ergebnis in der README unter Pool-Finder,
  „Nachgerechnet am 20.12.2026“. Kein Fehler in den Rechnungen gefunden.
- **Compound-Fehler gefunden und behoben** (Commit `3c45f3a`, durch die Fork-Tests von Nest und Alandale): Rewards
  kommen nach ihrem Tausch nur in einem Token an. War der halbe Betrag unter 0,1 % des Werts der Position
  (`DUST_FRACTION` gegen `heldValue`, seit 1.9.3), tauschte der Bot nicht, zahlte nichts ein und meldete trotzdem
  „Compound fertig … ist aufgestockt“. Bei gestakten Positionen kostete das Entstaken und Staken umsonst Gas (Aero mit
  50 % APR und täglichem Compound: etwa jeder zweite Compound). Jetzt zählt die Position nur, wenn das Budget ohne
  Tausch zum größten Teil passt (`fittingValue`); ohne Einzahlung sagt die Meldung das (`RebalanceState.deposited`).
- **Funktionsprüfung (20.12.2026), alles grün:** `npm test` 470, `tsc`, `npm run e2e` 64 ✔, `e2e:uniswap` 18,
  `e2e:pancake` 16, `e2e:sushi` 18, `e2e:uniswap-v4` 24, `e2e:walletconnect` 12, `e2e:solana` 76, `test:app` 182 ✔
  („24580 in 1694 Multicall3-Anfragen, 661 einzeln“, nach dem Compound-Fix), `test:web` 14. Forks mit echten Verträgen:
  Uniswap V4 Base (3 Permit2-Signaturen), Pharaoh, Blackhole, Thena, Supernova, KittenSwap (erst im zweiten Lauf:
  `targetIsTooOld()` im Plugin, Live-Zustand von HyperEVM), PancakeSwap-Farm, Fables (alle 7 Teile; Test: Wal 1 Mio.
  USDG, größere Tausche), Alandale und Nest (nach dem Fix), Hybra, Vaults Base (6 Vaults, IPOR mit Sperrfrist
  abgelehnt wie gewollt; 20 min, mainnet.base.org langsam), „Anlegen“ auf Base, BNB Chain, Avalanche, Robinhood Chain
  (12 min, RPC langsam; Aero dort ohne passenden Pool), Ethereum, X Layer, Ink und HyperEVM (alle sechs DEXe; Test:
  KittenSwap mit verschobener Positionsnummer `nextIdSlot` wie in `integral-fork.ts`, sonst lehnt die Farm ab), dazu
  der Rebalance auf X Layer (`FORK_REBALANCE=1`). Skripte und Logs der Prüfung lagen nur im Scratchpad.
- Umgebung: `api.hyperliquid.xyz` auf Wunsch der Prüfung freigegeben (vom Nutzer bestätigt).

**Danach:** dem Nutzer das Ergebnis berichten und fragen, ob 1.49.0 released werden soll (Ablauf unten). Neue
Funktionen erst nach der Antwort darauf („bevor neue Features dazukommen“).

### Übergabe (19.12.2026 abends, vierter Stand)

**Letzter Auftrag** (mit Keystore, Session auf `claude/bold-dirac-3hmh3t`): „Weiter mit Übergabe und alle offenen
Punkte abarbeiten / Die muss beim Design noch deutlich optimiert werden mehr mit Farben arbeiten etc / Alles der reihe
nach“, zuletzt **„Alles sichern und Übergabe und alles was noch offen ist aktualisieren“** (dieser Stand). Released:
**1.43.0** (aus dem WIP von `claude/tender-franklin-0um5ex`), **1.44.0** (alle Farmen von Supernova, Blackhole, Thena,
KittenSwap, Hybra, Pharaoh und Ramses von der Chain im Pool-Finder), **1.45.0** (Design mit mehr Farben), danach
(„Weiter“) **1.46.0** (Fables-Suche über die Logs, aus einer sauberen Kopie von `ec9c309` gebaut) und **1.47.0**
(xStocks auf Solana mit ihrem Faktor, Abschnitt unten), dann („Weiter“) **1.48.0** (Meteora DLMM auf Solana und
der Rebalance-Fork-Test auf X Layer und Ink, Abschnitt unten). Danach kam der Keystore noch einmal ohne Text (gleiche
Prüfsumme): als „Weiter“ genommen und **1.49.0** gebaut (Solana: Rewards in die Token des Paars getauscht,
Meteora-Positionen der Wallet gefunden, Abschnitt unten). Zuletzt **„Alles sichern sofort und Übergabe mit allem was
offen ist updaten“** (dieser Stand): Code von 1.49.0 committet und auf den Branch gepusht, **nicht released**.

**Zuerst: Release 1.49.0 abschließen** (versionCode 77 und `versionName '1.49.0'` stehen schon in
`android/app/build.gradle` auf dem Branch, `main` ist auf 1.48.0). Auf dem Endstand (`b732ba9`) sind `npm test`,
`tsc`, `npm run e2e:solana` und `npm run test:app` ganz grün (Abschnitt 1.49.0). Offen ist nur der übliche Ablauf aus
einer sauberen `git worktree` (unten „Ablauf eines Releases“): `npm test`, `tsc`, `npm run test:web`,
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks` (0 Lint-Hinweise), `node scripts/release.mjs …`,
Zertifikat, Commit, Branch nach vorn, Push Branch, Vorfahren-Prüfung, Push nach `main`, `version.json` prüfen. Der
Keystore dieser Session liegt im Scratchpad (`keys/`); in einer neuen Session braucht es ihn wieder vom Nutzer.

**Offen, der Reihe nach:**
1. ~~**Design „deutlich optimiert, mehr mit Farben“**~~ (released in 1.45.0).
2. ~~**Fables-Positionssuche über die Logs**~~ (released in 1.46.0, Abschnitt unten).
3. ~~**xStocks auf Solana mit „Scaled UI Amount“**~~ (released in 1.47.0, Abschnitt unten).
4. ~~**Meteora** (Solana, DLMM, Bins)~~ (released in 1.48.0, Abschnitt unten).
5. ~~**Rebalance-Fork-Test auf X Layer und Ink**~~ (grün, in 1.48.0 committet, Abschnitt unten).
6. **Graue Token-Logos** (AAA1, ohne Foto ungeklärt).
6a. **Solana-Transaktionen der Version 1 beobachten:** Auf Mainnet sind sie seit 2026 da (am 19.12.2026 waren 23 der
   letzten 27 Transaktionen des Paars SOL/USDC von Meteora Version 1). Die App baut ihre eigenen legacy, Jupiter
   (`/swap/v1/swap`) und Raydium (`txVersion: 'V0'`) liefern ihr am 19.12.2026 noch Version 0. `parseMessage` in
   `src/solana/tx.ts` kennt nur legacy und v0: Liefert ein Tausch-Dienst oder eine Seite im Browser (Solana-Wallet
   für Seiten) Version 1, lehnt die App ab. Dann das Format von Version 1 an echten Bytes lesen und einbauen (die
   JSON-Antwort von `getTransaction` mit `maxSupportedTransactionVersion: 1` hat `message.transactionConfig`).
7. **Zeitplan des Fables-Spiegels mit dem Nutzer besprechen** (in der Antwort zu 1.47.0 gefragt, noch keine Antwort):
   bis 18:30 UTC nur vier Läufe (00:01 von Hand, 02:32, 08:30 und 14:33 Zeitplan, alle erfolgreich), erwartet wären
   gut 70. Die Web-App zeigt FABLES dann als „mindestens … Stand hh:mm“.
   Möglichkeiten: so lassen, oder ein externer Zeitgeber startet den Workflow über `workflow_dispatch` (braucht einen
   GitHub-Schlüssel mit Actions-Rechten, den nur der Nutzer anlegt und dort speichert, nie im Repo). Keine Schleifen im
   Job (die Actions-Regeln verbieten den Missbrauch als Server). Die Positionssuche (Punkt 2) braucht den Spiegel nicht.
8. **Danach mögliche Punkte (ohne eigenen Auftrag, aus älteren Abschnitten), der Reihe nach:** Meteora-Suche liest nur
   die letzten 1.000 Transaktionen der Wallet (ältere bräuchten `before`-Seiten); Meteora-Abziehen ohne Mindestbeträge
   an der Chain (nur die Simulation zeigt sie); Reward-Tausch der EVM-Farmen nur über direkte Pools (Zwei-Schritt-Routen,
   Bonus-Rewards im APR, Thenas Pools ohne Farm); Pharaoh: APR der PHAR-Rewards an der Position und weitere Reward-Token
   des Gauges; Uniswap V4: Positionssuche über einen Indexer (heute nur die letzten Blöcke); Vaults: Fork-Prüfung auf
   Ethereum/OP (`FORK_CHAIN=1|10 npm run fork:vaults`); PancakeSwap auf der Robinhood Chain (QuoterV2 unbekannt).

**Erledigt aus der alten Liste:** 0 (Supernova „nur wenige Verträge“) und 0a (alle Pools aller Anbieter) in 1.44.0,
1 (Release 1.43.0); dazu das Design in 1.45.0 und die Fables-Suche (alter Punkt 2) in 1.46.0.

**Fristen (nur der Nutzer):** Relay drosselt `/quote/v2` ab 9.1.2027 und schaltet es am 23.2.2027 ab: vorher bei
relay.link einen Schlüssel beantragen und unter Optionen → „Bridge (Relay)“ eintragen (sonst geht die Bridge nicht
mehr). Play Protect: Konto in der Android Developer Console, Paketname `de.aerobot.rebalancer` und Zertifikat
registrieren (siehe „Play-Protect-Warnung beim Installieren“ in der README).

**Am Gerät prüfen (nur der Nutzer):** die Liste unter „Als Nächstes (Reihenfolge)“ (AAA00000000000000 für 1.46.0 und
abwärts). Keins der Releases ab 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

**Umgebung dieser Session:** persönliche Umgebung „Trading-bot-“ (`env_01GqHDCoghTmmiFiPFwmzr1Y`) mit Setup-Skript
(Werkzeuge unter `/opt/conan-tools` waren da). Ergänzt (vom Nutzer bestätigt): ethereum-rpc.publicnode.com,
bsc-rpc.publicnode.com, avalanche-c-chain-rpc.publicnode.com, rpc.xlayer.tech, rpc-gel.inkonchain.com,
solana-rpc.publicnode.com, dlmm-api.meteora.ag, lite-api.jup.ag. rpc.hyperliquid.xyz drosselt Skripte schnell („rate limited“), dann
rpc.hypurrscan.io. **Keystore** kam als Upload dieser Session (`android/keystore.properties`, gitignored, zeigt ins
Scratchpad); in einer neuen Session ist er weg, für ein Release braucht es ihn wieder vom Nutzer (Zertifikat vor dem
Release prüfen, SHA-256 unten). Released wird aus einer sauberen `git worktree` des Release-Commits (Symlink
`node_modules`, Kopie von `android/local.properties` und `android/keystore.properties`), damit unfertige Arbeit nicht
ins APK kommt.

**Ablauf eines Releases (wie 1.39.0 bis 1.46.0):** `npm test`, `npx tsc --noEmit -p .`, Fork-Tests des neuen DEX, `npm run
build:web`, `npm run test:app`, `npm run test:web`, `versionCode`/`versionName` in `android/app/build.gradle` (dort mit
einfachen Anführungszeichen: `versionName '1.41.0'`), erneut `npm run build:web` (die Web-App trägt den versionCode),
`gradle … -I /opt/conan-tools/maven-mirror.gradle -I /opt/conan-tools/xlint.gradle assembleRelease lintRelease
--rerun-tasks` (Lint: `grep -c "<issue " …/lint-results-release.xml` muss 0 sein), `node scripts/release.mjs "…"`,
`apksigner verify --print-certs`, CLAUDE.md, Commit, Push des Branches, `git fetch origin main && git merge-base
--is-ancestor origin/main HEAD`, `git push origin <branch>:main`, `release/version.json` auf main prüfen.

### Stand des Branches `claude/bold-dirac-3hmh3t` (released in 1.53.0; Commits `59e3a77`, `b732ba9`, dazu Portfolio-Trader und Compound-Fix vom 20.12.2026; vorher als 1.49.0 bzw. 1.52.0 geplant): Solana-Rewards, Meteora-Suche

Die nächsten offenen Punkte unter Solana (README „Noch nicht dabei“, Meteora-Suche aus 1.48.0).
- **Rewards in die Token des Paars** (`src/app/solana-positions.ts`): neuer Schritt `reward` im Job (withdraw →
  reward → swap → deposit, `STEP_TEXT` „Rewards tauschen“). `send` merkt andere Token, die eine Transaktion laut
  Simulation bringt, in `out.gained`; nach dem Abziehen (Rebalance, Compound) landen sie in `job.rewards`.
  `rewardStep` tauscht je Reward ab `REWARD_SWAP_MIN_USD` (1 $, Preis von Jupiter) über den `SolanaTrader` in den
  Token des Paars, von dem das Budget in Dollar weniger hat; ohne Preis, unter 1 $, ohne Weg oder bei gescheitertem
  Tausch bleibt er im Wallet (Eintrag im Verlauf der Position). `out.sold.mint` lässt `outLanded` nach einem Neustart
  am Guthaben des Rewards prüfen. `compoundUsd` zählt solche Rewards mit. „Abholen“ und „Auflösen“ unverändert.
- **Meteora-Positionen der Wallet finden** (`discoverMeteora`, Teil von `discover`, das jetzt NFT- und
  Meteora-Teil getrennt versucht): `SolanaRpc.signatures` (`getSignaturesForAddress`, bis 1.000 neue je Suche),
  `transactionAccounts` (`getTransaction` einzeln, publicnode erlaubt nur eine je Anfrage, mit
  `maxSupportedTransactionVersion: 1`), Konten der Transaktionen mit dem Programm von Meteora, davon der Kopf
  (`accountHeads` mit `dataSlice` 72 Bytes, `positionHead`: Diskriminator, Paar, Besitzer). Stand im Speicher
  `solanaMeteoraSearch` (Wallet, neueste Signatur, noch zu lesende bis 3.000, gefundene, die noch nicht in der App
  sind); je Suche höchstens 150 Transaktionen (`METEORA_SEARCH_PER_RUN`), an einer Grenze des Knotens (429 usw.)
  hält sie an und macht beim nächsten Mal weiter, eine einzelne unlesbare Transaktion überspringt sie. Gelöscht mit
  der Wallet (`clear`).
- **Live geprüft (nur lesen, 19.12.2026):** an einer öffentlichen LP-Wallet von SOL/USDC (Unterzeichner einer
  `RebalanceLiquidity`): 1 offene Position in 27 s (150 Transaktionen), zweite Suche die nächsten 150. Dabei
  gefunden: Transaktionen der Version 1 (siehe Punkt 6a), mit `maxSupportedTransactionVersion: 0` lehnt publicnode
  sie ab. Jupiter liefert der App noch Version 0 (geprüft).
- **Tests:** `npm test` 463 (neu in `test/solana-positions.test.ts`: Rebalance tauscht RWD (5 × 2 $) in USDC und lässt
  DUST (0,50 $) im Wallet; Suche über die Transaktionen mit unlesbarer Transaktion, Grenze des Knotens, Fortsetzung,
  gemerkten Funden und fremder Wallet), `tsc`, `npm run e2e:solana` ganz grün 76 ✔ (neu in
  `e2e/solana-meteora-positions-test.ts`: ein neuer Bot findet die offene Position aus den Transaktionen der Wallet,
  geschlossene nicht, eine fremde Wallet nichts; `e2e/solana-svm.ts` beantwortet dafür `getSignaturesForAddress`,
  `getTransaction` und `dataSlice`; der Raydium-Compound mit echtem Reward läuft durch den neuen Schritt, der Reward hat
  dort keinen Preis und bleibt), `npm run test:app` mit dem Reward-Tausch (`59e3a77`) ganz grün 182 ✔ („24558 in 1689
  Multicall3-Anfragen, 646 einzeln“) und auf dem Endstand mit der Suche (`b732ba9`) ganz grün 182 ✔ („24537 in 1688
  Multicall3-Anfragen, 647 einzeln“; `e2e/solana-mock.ts` antwortet auf `getSignaturesForAddress` mit []). Noch
  nicht: `test:web`, Build, Lint, Release.
  Nicht am Gerät, nicht mit echtem Geld, nicht mit einem echten Reward eines Pools mit Preis.

### Übergabe (20.12.2026 vormittags, siebter Stand)

**Letzter Auftrag** (Session auf `claude/fervent-wright-o6okqu`, Keystore im Scratchpad dieser Session): **„Sichere erstmal
alles was noch offen ist in der Übergabe / Danach vollständige Analyse der App / Suche nach allen Schwachstellen und
alle Verbesserungen / Mach die App weiterhin besser“**. Gesichert in `024a9f8`, dann Analyse und Release **1.51.0**
(Abschnitt unten).

**Analyse (20.12.2026), Ergebnis:**
- **Sicherheit solide, nichts Kritisches gefunden:** Java-Brücke nur für die eigene Seite (`addJavascriptInterface` nur
  an der Engine-WebView, Assets mit CSP `connect-src 'none'`, fremde Seiten nur über `addWebMessageListener` mit
  Ursprungsliste), kein `innerHTML`/`eval`, Updater prüft SHA-256, Versionscode und Zertifikat, http-RPC nur im
  Heimnetz, Telegram-Token wird aus Fehlern entfernt, Permit-Signaturen im Browser mit Warnung. `npm audit`: `ws` in
  ethers (nur Node, nicht in der App) per `overrides` auf 8.23.4, jetzt 0 Lücken.
- **Gefunden und behoben (1.51.0):** (1) Perps: Brach die Antwort auf eine ausgeführte Order ab (Handy-Netz), hielt
  der Bot die eigene Hebel-Position für fremd, sperrte den Coin und ließ sie **ohne Stop**. (2) Perps: der Stop kam
  erst beim nächsten Blick (im Hintergrund bis zu einer Minute ohne Schutz). (3) Perps: mit Cross-Marge (andere
  Positionen, weniger USDC) konnte die Liquidation vor dem Stop liegen. (4) Bots: eine Transaktion ohne Bestätigung
  oder ein Ende der App mitten in einer Aktion führte zum zweiten Kauf. (5) Das Limit „24 Aktionen am Tag“ blockierte
  auch Schützendes (Positionen schließen, Positions-Schutz, Verkäufe des Lern-Traders, Abholen). (6) Löschen eines
  Perps-Traders sagte „Coins bleiben im Wallet“ (falsch: Positionen bleiben offen), es gab keinen Weg, alles zu
  schließen. (7) Texte: „Akku-Optimierung aus“ mit Warnzeichen las sich wie erledigt; „Marge bis zur Liquidation“
  zeigte die Erhaltungsmarge. Dazu toter Code (unbenutzte Importe, `RESERVE_STEPS`).
- **Nicht geändert, nur notiert:** Perps buchen Stop-Ausführungen zum Stop- bzw. Kurs, nicht zum echten Preis
  (`userFills` von Hyperliquid wäre genauer); Übersicht zeigt Positionen in der Wallet-Karte und als eigene Karte
  (doppelt); Bundle 3,6 MB (Kompilieren am Rechner ≈ 35 ms, am Handy geschätzt 0,2–0,4 s); App-Test-Schritt
  „Orca-Pool im Finder“ wartete nicht auf die neue Liste (Test jetzt robuster).

**Offen, nur mit dem Nutzer:**
1. **Graue Token-Logos** (AAA1): ohne Foto ungeklärt (der Logo-Dienst antwortet bei Fehlschlag mit 404, dann zeigt die
   App farbige Buchstaben; grau ist also nicht der Ersatz).
2. **Zeitplan des Fables-Spiegels**: Frage aus 1.47.0 und 1.50.0 ohne Antwort. Läufe bis 20.12.2026 05:14 UTC: 00:01
   (von Hand), 02:32, 08:30, 14:33, 18:47, 21:45, 00:09, 05:14 (Zeitplan), alle erfolgreich; etwa alle 3–6 h statt alle
   15 min. Möglichkeiten wie unter Punkt 7 weiter unten.
3. **Am Gerät prüfen:** Liste „Als Nächstes (Reihenfolge)“, zuerst 1.51.0/1.50.0 (Perps im Testmodus, dann klein mit
   echtem Geld; Position und Stop auf app.hyperliquid.xyz vergleichen; „Alle Positionen schließen“).
4. **Fristen:** Relay-Schlüssel vor dem 23.2.2027 (Drosselung ab 9.1.2027), Play Protect (siehe unten).

### 1.51.0 (released 20.12.2026 vormittags, Branch `claude/fervent-wright-o6okqu`, versionCode 79): Schwachstellen der Bots

- **Perps, verlorene Antwort:** `PortfolioBook.perpsOrder` (`PerpsOrderSent` in `src/bots.ts`) wird vor dem Senden
  gespeichert (`saveState`), nach dem Buchen gelöscht; eine Ablehnung der Börse ist `CoreRefusal` (Unterklasse von
  `BotError`, aus `coreAction`) und löscht sie auch. `takeOverLostOrder` (zu Beginn von `syncPerps`): Position im
  Konto in Richtung der Order um höchstens ihre Größe (+1 %) gewachsen → übernommen zum Einstieg der Börse (Gebühr
  gebucht); reduce-only geschrumpft → Gewinn zum Kurs gebucht, kein „Stop ausgelöst“-Sperren.
- **Perps-Stops:** `perpsStops` läuft auch gleich nach einer Order im selben Blick; `safeStopPx`/
  `stopBeyondLiquidation` (`src/trading/portfolio-perps.ts`, `STOP_LIQUIDATION_MARGIN` 3 %) halten den Stop vor der
  Liquidation und setzen ihn neu, wenn die Liquidation näher kommt (Warnung im Protokoll).
- **„Alle Positionen schließen“:** `BotRunner.closePerps(id, progress)` setzt `book.halted` („Von dir ausgelöst …“) und
  ruft `stepPortfolioPerps` mit `confirmed` bis alles zu ist (nur reduzierend, auch mit Not-Aus); Knopf
  `.portfolio-perps-close` auf der Karte (Dialog „Alle schließen“, `runTrade` mit Fingerabdruck/PIN; `runTrade` jetzt in
  `TraderViewHooks`). Löschen-Dialog nennt offene Perps-Positionen. `portfolioModeChanged` löscht auch `stopped` und
  `perpsOrder`.
- **Keine doppelte Aktion:** `BotState.inFlight` (`BotInFlight`: Titel, Dollar, Chain, `limited`, Nonce `latest` vor der
  Aktion) in `act` vor `plan.run` gespeichert (nicht für `HYPERCORE_ID`), gelöscht nach Erfolg oder klarem Fehler, nur
  „Keine Bestätigung“ lässt ihn stehen. `step` ruft zuerst `settleInFlight`: Nonce gleich → weiter; offene
  Transaktion (pending > latest) → warten bis 30 min; neue Nonce → „Unklar, ob … ausgeführt wurde“, zählt fürs
  Tageslimit, Sparplan nimmt den nächsten Termin, andere warten 30 min.
- **Limits:** `act` prüft `limitProblem` nur noch für `limited` Aktionen (vorher hielt `MAX_ACTIONS_PER_DAY` auch
  Schützendes auf).
- **Texte:** Akku-Optimierung („aus: läuft auch im Standby“ bzw. „an: im Standby kann der Bot aussetzen“), Perps-Konto
  „Puffer bis zur Liquidation … (Erhaltungsmarge …)“.
- **Tests:** `npm test` 483 (neu in `test/bot-runner.test.ts`: verlorene Antwort übernommen, Ablehnung nicht
  übernommen, „Alle Positionen schließen“ auch nach 24 Aktionen, Stop vor einer näheren Liquidation, Kauf ohne
  Bestätigung nicht wiederholt, offene Transaktion wartet; `test/hyperliquid-perps.test.ts` sichere Stops), `tsc`,
  `npm run test:app` ganz grün 186 ✔ („23857 in 1701 Multicall3-Anfragen, 653 einzeln“; neu: „Alle Positionen schließen“ schließt nur reduzierend, löscht den Stop, mit Fingerabdruck/PIN; der Schritt „Pool-Finder auf Solana“ wartet jetzt auf die Liste mit den Solana-Pools, ein Lauf davor scheiterte dort an der Zeit), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft (APK 2.824.103 Bytes). Nicht am Gerät, nicht mit echtem Geld, nicht gegen die echte Börse.

### Übergabe (19.12.2026 nachts, fünfter Stand)

**Letzter Auftrag** (Session auf `claude/fervent-wright-o6okqu`, Keystore aus dem Upload davor): **„Alles was offen ist
weiter abarbeiten / Kümmere dich danach um die bots / Insbesondere Portfolio bot / Umfass da auch leverage trading“**.
Released: **1.50.0** (Abschnitt unten: Portfolio-Trader mit Hebel auf Hyperliquid, Logos der Solana-Pools).
- Offener Punkt 6 (graue Token-Logos): Ursache ohne Foto nicht gefunden. Geprüft: token-icons.llamao.fi und
  icons.llamao.fi antworten für Unbekanntes mit 404 (kein grauer Platzhalter), CoinGeckos Bilder ohne CORS laufen
  in der Web-App über `no-cors`; Ersatz sind farbige Buchstaben (`tokenColor`, hsl 45 %/42 %, also gedämpft). Neu:
  Solana-Pools im Pool-Finder zeigen Jupiters Logos (`SolanaTokens.known`, `SolanaPositions.logoOf`, `pairLogos(…,
  logoUrls)`), vorher nur Buchstaben. Weiter Foto nötig.
- Offener Punkt 7 (Fables-Spiegel): unverändert, Entscheidung des Nutzers steht aus.
- Umgebung dieser Session: `env_01AQLqryzTsPAUeviujCdrU5` („Trading-bot-“), ergänzt token-icons.llamao.fi,
  icons.llamao.fi, coin-images.coingecko.com. Die RPCs von OP, Polygon, Avalanche, Unichain, X Layer, Mantle, Arc fehlen
  dort (der App-Test läuft trotzdem grün, die App weicht aus).

### 1.50.0 (released 19.12.2026 nachts, Branch `claude/fervent-wright-o6okqu`, versionCode 78): Portfolio-Trader mit Hebel

- **Messung zuerst** (Skript nur im Scratchpad: Tageskerzen und stündliches Funding von Hyperliquid für 12 Coins,
  `candleSnapshot` 1d ab 2020-08, `fundingHistory` ab 2023-05; davor Grundsatz 0,01 %/8 h; Kosten 0,1 % je Order).
  9 Coins ab 2021-06, Ruhig: DEXen +77 % (DD 28), Perps 1× +51 % (29, Funding −33 % des Startkapitals), 2× +88 % (53),
  3× +97 % (68); Shorts „net“ 1× +66 % (35), 2× +98 % (61); Shorts nur unter allen Schnitten („below“) schlechter.
  Normal: 2× +30 % (71), 3× −2 % (86), Shorts 2× −45 % (84). Ab 2025 Ruhig: DEXen +10 %, Shorts 1× +55 %, 2× +121 %.
  Stops an der Börse (0,35/L und 0,8/L) kosteten in jeder Messung; keine Liquidation bei ≤ 3× (alle Coins am Tagestief
  gegen 3 % Erhaltungsmarge). **Entscheidung:** Hebel 1/1,5/2/3, über 1× nur mit „Ruhig“ (`checkBot`), Shorts
  optional (Regel „net“, `PERPS_SHORT_RULE`), Stop nur als Schutz vor Liquidation (`perpsStopDistance` = min(0,5, 0,8/L)).
- **Code:** `src/hyperliquid-perps.ts` (Markt, Konto, offene Orders, Orders/Stops/Hebel/Cancel wie hyperliquid-python-sdk;
  Test mit den Signaturen aus dessen `tests/signing_test.py`, Fixture `test/fixtures/hl-perps.json` mit echten
  Antworten), `src/trading/portfolio-perps.ts` (`perpsMoves`, Stop-Abstand), `reviewPortfolio(…, { perps })` mit Hebel,
  Shorts, Funding, Stop, Liquidation. `PortfolioBot.venue/leverage/shorts`, `PortfolioBook.perps/leverageSet/
  fundingUsd/feesUsd/account/stopOids/stopped`. `bot-runner.ts` `stepPortfolioPerps` (Papier: `paperPerpsLook`,
  `paperPerpsFill`; echt: `syncPerps` gleicht Buch und Konto ab, fremde Positionen sperren den Coin, verschwundene
  Positionen = Stop/von Hand, bucht Funding aus `cumFunding.sinceOpen`; `perpsTrade` über `act` (Limits nur für neue
  Exposition), `perpsStops` setzt je Position einen reduce-only Stop-Market und setzt ihn nach). Ein ausgelöster Stop
  sperrt den Coin bis zur nächsten Tageskerze. `coreErrorText`/`coreNonce` jetzt in `src/hypercore.ts` (geteilt mit der
  HyperCore-Karte). Formular „Handelt auf“ (Spot/Perps), Hebel, Short; Karte `.portfolio-perps` mit Positionen, Stop,
  Liquidation, Funding, Perps-Konto; Rückblick mit Vergleich zu DEXen.
- **Tests:** `npm test` 476 (neu `test/hyperliquid-perps.test.ts`, drei Perps-Tests in `test/bot-runner.test.ts` mit
  nachgespielter Börse, die jede Signatur prüft), `tsc`, `npm run test:app` ganz grün 186 ✔ („23851 in 1698
  Multicall3-Anfragen, 648 einzeln“; neu: Formular, Papier-Position, automatisch Hebel 2× Cross, ETH-Perp-Kauf für
  419 $, Stop bei 1.800 $, Screenshots `38h`…`38j`; „13 von 13 Bots an“; der Pool-Finder-Schritt wartet jetzt auf
  „Aktualisieren“ (`refreshFinder`), mit fehlenden RPCs lud der Finder länger als 30 s), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert, Zertifikat geprüft (APK
  2.822.211 Bytes). **Nicht am Gerät, nicht mit echtem Geld, nicht gegen die echte Börse** (ein
  Wegwerf-Schlüssel ohne Guthaben bekäme nur „User does not exist“).

### Übergabe (19.12.2026 nachts, vierter Stand)

**Letzter Auftrag** (mit Keystore, Session auf `claude/fervent-wright-o6okqu`, Foto des Pool-Finders: AGENC/SOL auf
Meteora ohne Tabelle, USDT/GAIB auf Uniswap V4 mit „APR je Range“): **„Die Meteor Pools müssen genau so aufschlüsselt
sein mit Intervallen wie alle anderen auch / Orca ebenso“**, dazu **„Raydium hat die Aufschlüsselung ebenso noch
nicht“** und **„Sonst danach weiter alles was noch offen ist der Reihe nach abarbeiten“**. Released: **1.49.0**
(Abschnitt unten). Offen bleiben die Punkte 6 und 7 der Liste unten (beide brauchen den Nutzer: Foto der grauen Logos,
Entscheidung zum Zeitplan des Fables-Spiegels; bis 20:30 UTC lief er fünfmal: 00:01 von Hand, 02:32, 08:30, 14:33,
18:47 Zeitplan, alle erfolgreich).

### Übergabe (19.12.2026 abends, dritter Stand)

**Letzter Auftrag** (mit Keystore, Session auf `claude/bold-dirac-3hmh3t`): „Weiter mit Übergabe und alle offenen
Punkte abarbeiten / Die muss beim Design noch deutlich optimiert werden mehr mit Farben arbeiten etc / Alles der reihe
nach“, zuletzt **„Alles sichern und Übergabe und alles was noch offen ist aktualisieren“** (dieser Stand). Released:
**1.43.0** (aus dem WIP von `claude/tender-franklin-0um5ex`), **1.44.0** (alle Farmen von Supernova, Blackhole, Thena,
KittenSwap, Hybra, Pharaoh und Ramses von der Chain im Pool-Finder), **1.45.0** (Design mit mehr Farben), danach
(„Weiter“) **1.46.0** (Fables-Suche über die Logs, aus einer sauberen Kopie von `ec9c309` gebaut) und **1.47.0**
(xStocks auf Solana mit ihrem Faktor, Abschnitt unten), dann („Weiter“) **1.48.0** (Meteora DLMM auf Solana und
der Rebalance-Fork-Test auf X Layer und Ink, Abschnitt unten).

**Offen, der Reihe nach:**
1. ~~**Design „deutlich optimiert, mehr mit Farben“**~~ (released in 1.45.0).
2. ~~**Fables-Positionssuche über die Logs**~~ (released in 1.46.0, Abschnitt unten).
3. ~~**xStocks auf Solana mit „Scaled UI Amount“**~~ (released in 1.47.0, Abschnitt unten).
4. ~~**Meteora** (Solana, DLMM, Bins)~~ (released in 1.48.0, Abschnitt unten).
5. ~~**Rebalance-Fork-Test auf X Layer und Ink**~~ (grün, in 1.48.0 committet, Abschnitt unten).
6. **Graue Token-Logos** (AAA1, ohne Foto ungeklärt).
7. **Zeitplan des Fables-Spiegels mit dem Nutzer besprechen** (in der Antwort zu 1.47.0 gefragt, noch keine Antwort):
   bis 18:30 UTC nur vier Läufe (00:01 von Hand, 02:32, 08:30 und 14:33 Zeitplan, alle erfolgreich), erwartet wären
   gut 70. Die Web-App zeigt FABLES dann als „mindestens … Stand hh:mm“.
   Möglichkeiten: so lassen, oder ein externer Zeitgeber startet den Workflow über `workflow_dispatch` (braucht einen
   GitHub-Schlüssel mit Actions-Rechten, den nur der Nutzer anlegt und dort speichert, nie im Repo). Keine Schleifen im
   Job (die Actions-Regeln verbieten den Missbrauch als Server). Die Positionssuche (Punkt 2) braucht den Spiegel nicht.

**Erledigt aus der alten Liste:** 0 (Supernova „nur wenige Verträge“) und 0a (alle Pools aller Anbieter) in 1.44.0,
1 (Release 1.43.0); dazu das Design in 1.45.0 und die Fables-Suche (alter Punkt 2) in 1.46.0.

**Fristen (nur der Nutzer):** Relay drosselt `/quote/v2` ab 9.1.2027 und schaltet es am 23.2.2027 ab: vorher bei
relay.link einen Schlüssel beantragen und unter Optionen → „Bridge (Relay)“ eintragen (sonst geht die Bridge nicht
mehr). Play Protect: Konto in der Android Developer Console, Paketname `de.aerobot.rebalancer` und Zertifikat
registrieren (siehe „Play-Protect-Warnung beim Installieren“ in der README).

**Am Gerät prüfen (nur der Nutzer):** die Liste unter „Als Nächstes (Reihenfolge)“ (AAA00000000000000 für 1.46.0 und
abwärts). Keins der Releases ab 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

**Umgebung dieser Session:** persönliche Umgebung „Trading-bot-“ (`env_01GqHDCoghTmmiFiPFwmzr1Y`) mit Setup-Skript
(Werkzeuge unter `/opt/conan-tools` waren da). Ergänzt (vom Nutzer bestätigt): ethereum-rpc.publicnode.com,
bsc-rpc.publicnode.com, avalanche-c-chain-rpc.publicnode.com, rpc.xlayer.tech, rpc-gel.inkonchain.com,
solana-rpc.publicnode.com, dlmm-api.meteora.ag, lite-api.jup.ag. rpc.hyperliquid.xyz drosselt Skripte schnell („rate limited“), dann
rpc.hypurrscan.io. **Keystore** kam als Upload dieser Session (`android/keystore.properties`, gitignored, zeigt ins
Scratchpad); in einer neuen Session ist er weg, für ein Release braucht es ihn wieder vom Nutzer (Zertifikat vor dem
Release prüfen, SHA-256 unten). Released wird aus einer sauberen `git worktree` des Release-Commits (Symlink
`node_modules`, Kopie von `android/local.properties` und `android/keystore.properties`), damit unfertige Arbeit nicht
ins APK kommt.

**Ablauf eines Releases (wie 1.39.0 bis 1.46.0):** `npm test`, `npx tsc --noEmit -p .`, Fork-Tests des neuen DEX, `npm run
build:web`, `npm run test:app`, `npm run test:web`, `versionCode`/`versionName` in `android/app/build.gradle` (dort mit
einfachen Anführungszeichen: `versionName '1.41.0'`), erneut `npm run build:web` (die Web-App trägt den versionCode),
`gradle … -I /opt/conan-tools/maven-mirror.gradle -I /opt/conan-tools/xlint.gradle assembleRelease lintRelease
--rerun-tasks` (Lint: `grep -c "<issue " …/lint-results-release.xml` muss 0 sein), `node scripts/release.mjs "…"`,
`apksigner verify --print-certs`, CLAUDE.md, Commit, Push des Branches, `git fetch origin main && git merge-base
--is-ancestor origin/main HEAD`, `git push origin <branch>:main`, `release/version.json` auf main prüfen.

### 1.49.0 (released 19.12.2026 nachts, Branch `claude/fervent-wright-o6okqu`, versionCode 77): APR je Range auf Solana

- **Pool-Finder:** Karten von Orca, Raydium und Meteora zeigen „APR je Range“ wie die EVM-Pools, auch ohne
  Solana-Wallet (`SolanaPositionsHooks.rpc/tokens` aus der `SolanaView`). `depthReadable` nimmt Pools mit `solana`, der
  Leser der UI ruft `SolanaPositions.poolDepth(dex, mintA, mintB, { feeRate, tvlUsd, binStep })` (`meteoraBinStep` liest
  „binStep 400“ aus `poolMeta`). Orca/Raydium: Angebot aus `poolsForPair` (Raydium über die Gebühr, Orca über das TVL,
  höchstens Faktor 4 daneben, sonst keine Tabelle), Pool von der Chain, Q64.64 → Q64.96, `poolDepthGauge`.
- **Meteora-Paare ohne API:** Adressen abgeleitet (live geprüft 19.12.2026): alte Paare `[Mints sortiert, Bin-Schritt
  u16]` (SOL/USDC `HTvj…ashR`), neuere `[Preset-v2-Adresse, Mints]` (SPYx/SOL aus Preset 71). Presets v2 =
  PDA `["preset_parameter2", Index u16]`, 192 Bytes (Bin-Schritt @8, Base-Faktor @10, Index @28, Potenz @30); am
  19.12.2026 394 Stück (0…393), bis 60 je Bin-Schritt. `meteoraPresets` liest sie seitenweise zu 50 bis zu einer leeren
  Seite und hält sie eine Woche (Speicher `meteoraPresets`, ohne Treffer nach einem Tag neu). Paare eigener Schlüssel
  (MELANIA/USDC `9Diru…2ad`) nur über Jupiters Quote (`jupiterMeteoraKeys`).
- **Bins:** `binDepthGauge` (`src/gauge-pools.ts`): Median von `binLiquidity` (x · Preis + y, roh in Y) der Bins
  aktiv ±2, je Breite die Bins von `binsForPercent` (Bins darüber zu 1/step^k bewertet), `GaugeAprs.bins` → Zeile
  „Bins“ in `rangeAprBox` und Hinweis. „Im Bot anlegen“ (Solana) nennt die erwartete APR der gewählten Range
  (`pairPoolsDialog({ expectedApr })`, `RangeReader.gauge(pool, widths)`).
- **Kurse:** Jupiter erlaubt nur wenige Abfragen in Folge (`x-ratelimit-remaining` 3, 2, 1). Deshalb `warmPrices`
  (Mints der gezeigten Karten in einem Aufruf, höchstens alle 30 s), `SolanaTokens.info` teilt laufende Anfragen,
  Rückfall Dollar-Stablecoins (`SOLANA_DOLLARS`: USDC, USDT, USDG, PYUSD, USD1), dann TVL über die Tresore
  (`usdFromTvl`).
- **Live (nur lesen, 32 Pools aus DefiLlama):** alle Orca- und Raydium-Pools mit Tabelle, Meteora bis auf Paare ohne
  Liquidität am Preis (ARC/USDC, JUPUSD/USDC). Plausibel: Orca SOL/USDC 0,04 % ±1,5 % 782 %, Raydium SOL/USDC 0,04 %
  712 %, Meteora SOL/USDC Bin-Schritt 4 411 % (69 Bins).
- **Tests:** `npm test` 469 (neu `test/solana-depth.test.ts` mit echten Konten `test/fixtures/solana-depth.json`:
  Presets, Ableitung, Bins, Meteora und Raydium über `poolDepth`, Leser), `tsc`, `npm run test:app` (neu: Orca
  GLDx/USDC und Meteora SPYx/SOL im Pool-Finder mit „APR je Range“, Zeile „Bins“ 5/15/35/69, Screenshot
  `13k-pool-meteora-range`), `npm run test:web`, `assembleRelease`/`lintRelease`. Nicht am Gerät.

### 1.48.0 (released 19.12.2026 abends, Branch `claude/bold-dirac-3hmh3t`, versionCode 76): Meteora DLMM

Punkte 4 und 5 der Übergabe. Notizen der Vorbereitung: `notes/meteora.md`.
- **Kern** `src/solana/meteora-dlmm.ts` (Programm `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`, IDL 0.13.1, an der
  Chain geprüft): Paar 904 Bytes (activeId @76, binStep @80, status @82, Mints @88/@120, Reserven @152/@184, Rewards
  ab @264 je 144, Oracle @552, Bitmap @584, Token-Programme @880/@881), Bin-Array 10.136 Bytes (70 Bins zu 144 ab @56;
  Bytes 48…80 eines Bins sind Rewards je Token nur ohne Limit-Orders, `supportsLimitOrders`), Position 8.120 Bytes
  (+112 je Bin über 70; lower @7912, upper @7916, Anteile @72, Rewards @1192, Gebühren @4552). PDAs `bin_array`
  (i64 LE), `bitmap`, `__event_authority`; `positionHoldings` wie das SDK; `binsForPercent` höchstens 34 je Seite
  (69 Bins). Instruktionen: `initialize_bin_array` (≈ 261.000 CU, Miete 0,0264 SOL), `initialize_position2`,
  `add_liquidity_by_strategy2` (SpotImBalanced, Enum 6), `remove_liquidity_by_range2` (ohne Mindestbeträge; die
  Simulation zeigt sie), `claim_fee2`, `claim_reward2`, `close_position2`, `swap2`; optionale Konten = Programm-Id,
  `RemainingAccountsInfo` leer, Bin-Arrays als weitere Konten. `src/solana/meteora-plan.ts`: Abholen, Abziehen (mit
  oder ohne Schließen, 1 Mio. CU), Anlegen/Erhöhen (800.000 CU, fehlende Bin-Arrays je 300.000), WSOL,
  `meteoraSwapForRange`.
- **App** (`src/app/solana-positions.ts`): `SolanaDex = ClmmDex | 'meteora'`, `SolanaPool`/`SolanaPosition` als
  Vereinigungen (`MeteoraPool`: Bins als Ticks, Preis des aktiven Bins; `MeteoraPosition`: Adresse des Kontos als
  `mint`, `tickUpper` = oberer Bin + 1). `meteoraStep`: Rebalance schließt das Konto und öffnet ein neues
  (`job.newMint`, neues Keypair), Compound holt ab und zahlt in dieselbe ein; außerhalb der Range zahlt nur eine
  Seite ein. `positionMark` für Meteora: Hash der Bins. `locate`/`add` erkennen Positionskonten, Hinzufügen nur per
  Adresse (keine Suche: publicnode lehnt `getProgramAccounts` ab, kein NFT). Paare je Token-Paar über Jupiters Quote
  (`dexes=Meteora+DLMM&onlyDirectRoutes=true`, `meteoraOffers`; dlmm-api.meteora.ag antwortet 404).
- **Oberfläche:** Kachel und Karte im Reiter DEXe (`SOLANA_DEXES.meteora`, Logo `meteora-dlmm` eingebaut, jetzt 19
  DEX-Logos), Pool-Finder (`solanaDex` nimmt `meteora-dlmm`), Kosten im Dialog „Anlegen“, `poolUrl`
  app.meteora.ag/dlmm/<paar>. README (Solana-Positionen „Meteora (DLMM, ab 1.48.0)“, Für Entwickler).
- **Fork-Test Rebalance X Layer/Ink** (`FORK_REBALANCE=1 FORK_CHAIN=196|57073 FORK_DEAL=1 npm run fork:anlegen`):
  Uniswap V3 auf X Layer (300 USDC, nach dem Rebalance Rest 0,12 USDC) und Ink (gut 75 USDG, Rest ≈ 0) grün. Im
  Test: `NonceManager` (sonst „nonce too low“), Betrag = min(300, 90 % des übrigen Stablecoins), `provider.call` vor
  dem Mint für den Grund eines Reverts, Gaslimit × 1,5.
- **Tests:** `npm test` 461 (neu `test/meteora-dlmm.test.ts`), `tsc`, `npm run e2e:solana` ganz grün (75 ✔; neu
  `e2e/solana-meteora-test.ts` 9 ✔ und `e2e/solana-meteora-positions-test.ts` 6 ✔: der Bot der App gegen das echte
  Programm in LiteSVM, Schnappschuss SOL/USDC Bin-Schritt 1 und SPYx/SOL Bin-Schritt 20), `npm run test:app` ganz grün 182 ✔ („24540 in
  1686 Multicall3-Anfragen, 645 einzeln“; 24 DEX-Kacheln mit eingebauten Logos, Meteora-Karte, Screenshot
  `22c-dexe-meteora`), aus der sauberen Kopie: `npm test` 461, `tsc`, `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert, Zertifikat geprüft
  (APK 2.808.443 Bytes). Nicht am Gerät,
  nicht mit echtem Geld.

### 1.47.0 (released 19.12.2026 abends, Branch `claude/bold-dirac-3hmh3t`, versionCode 75): xStocks mit Faktor

Punkt 3 der Übergabe. Die xStocks auf Solana sind Token-2022 mit der Erweiterung „Scaled UI Amount“: Wallets zeigen
die Rohmenge × Faktor (SPYx am 19.12.2026 ≈ 1,0098).
- Token-2022 Extension Typ 25 (`ScaledUiAmount`, 56 Bytes: authority, `multiplier` f64 @32,
  `newMultiplierEffectiveTimestamp` i64 @40, `newMultiplier` f64 @48; TLV ab Byte 166): `mintUiMultiplier` in
  `src/solana/programs.ts`, `mintInfo` (`src/solana/rpc.ts`) und `mintInfoOf` (`solana-positions.ts`) geben
  `uiMultiplier`; Positionen rechnen Preis und Range mit `uiMultiplier(B)/uiMultiplier(A)`, Mengen und Dollarwerte ×
  Faktor (`solana-positions-ui.ts`, `solana-ui.ts` `units(raw, decimals, multiplier)`), Tausch (`solana-swap.ts`:
  `input/output.uiMultiplier`). README (Solana-Positionen, Für Entwickler).
- **Gegenprobe Jupiter (19.12.2026):** `price/v3` für SPYx liefert `usdPrice` 729,41 je **angezeigtem** Token und
  `scaledUiConfig.usdPricePrescaled` 736,53 je Rohmenge (Verhältnis = Faktor 1,00977); Quote 100 USDC → 13.571.691
  Roheinheiten ≈ 99,96 $. Die Annahme des Codes (angezeigt = roh × Faktor, Wert = angezeigt × `usdPrice`) stimmt.
- **Tests:** `npm test` 458 (neu mit echten Mint-Bytes `test/fixtures/solana-spyx-mint.json`), `tsc`, `npm run
  e2e:solana` ganz grün (der Test-Helfer `e2e/solana-swaps.ts` gibt Raydium jetzt bis zu 10 Tick-Arrays; mit dem
  frischen Mainnet-Schnappschuss scheiterte er sonst mit `NotEnoughTickArrayAccount`), `npm run test:app` ganz grün
  182 ✔ („24602 in 1699 Multicall3-Anfragen, 650 einzeln“), aus der sauberen Kopie: `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert, Zertifikat geprüft. Nicht
  am Gerät, nicht mit einem xStock einer Wallet des Nutzers.

### 1.46.0 (released 19.12.2026 abends, Branch `claude/bold-dirac-3hmh3t`, gebaut aus `ec9c309`, versionCode 74): Fables-Suche über die Logs

Punkt 2 der Übergabe (Fables-Positionssuche in der Web-App), gebaut nach dem Befund dort.

- `src/fables.ts`: `FABLES_HOOK_FIRST_BLOCK` (erste Prägung je Hook), `FABLES_LOG_SPAN` 10 Mio. Blöcke,
  `FABLES_LOG_GAP_MS` 500, `scanFablesRanges(getLogs, owner, latest, kept?, { span, gapMs, retryMs, keep })`: je Hook
  `eth_getLogs` mit `topics [Transfer, null, owner]` in Fenstern; nennt der RPC eine kleinere Grenze
  (`namedLogLimit`), wird das Fenster kleiner; `code 429` im JSON → bis 4-mal nach 4 s neu; jeder andere Fehler
  speichert den Stand (`keep`: `block`, `next` je Hook, gefundene Ranges) und wirft. `parseLogScan` liest ihn.
- `src/app/engine.ts` `findFables`: nur wenn die Wallet auf 4663 Transaktionen hat; Logs (`fablesFromLogs`, eigener
  `PostRpcProvider` ohne Multicall3-Bündelung) und Indexer (`fablesFromIndexer`, nur ohne `fablesDirect: false`, also
  nicht in der Web-App) parallel, jede Range wie bisher an der Chain geprüft. Stand je Wallet im Speicher
  `fablesSuche:<adresse>` (gelöscht mit „Wallet entfernen“). Erste Suche gut 130 Abfragen (≈ 45 s), danach 13.
- Texte (`ui.ts`: Fables-Karte der Web-App, Hinweis der Suche), README (Fables „Positionen finden (ab 1.46.0 auch in
  der Web-App)“, Für Entwickler).
- **Tests:** `npm test` (neu in `test/fables.test.ts`: Fenster, genannte Grenze, JSON-429, Fortsetzung, Abbruch mit
  HTTP 429 und `keep`), `tsc`, `npm run test:app` ganz grün 182 ✔ („25897 in 1686 Multicall3-Anfragen, 627
  einzeln“). Live (nur lesen): öffentliche Wallet 132 Abfragen in 43 s, genau die 9 Ranges des Indexers, zweite Suche
  13 Abfragen in 4 s; Engine im Modus der Web-App fand für einen Halter zwei gestakte Positionen, nach zwei Abbrüchen
  durch HTTP 429 setzte sie fort und war im dritten Lauf fertig. Für das Release (Kopie von `ec9c309`): `npm test` 457,
  `tsc`, `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise,
  signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit einer Wallet des Nutzers.

### 1.45.0 (released 19.12.2026 abends, Branch `claude/bold-dirac-3hmh3t`, versionCode 73): mehr Farben

Auftrag: „Die muss beim Design noch deutlich optimiert werden mehr mit Farben arbeiten etc“. Nur Oberfläche, der Bot
ist unverändert.

- **Farbschicht** am Ende von `web/style.css` (Abschnitt „color (1.45.0)“): neue Farben `--violet`, `--pink`, `--cyan`,
  `--orange`, `--teal` (mit `-soft`), Verläufe `--grad-accent|good|warm|cool|money`, Tönungen `--tint-…` als „r, g, b“
  (kein `color-mix`: ältere WebViews). Jede `.card` nimmt `--tint` für einen leichten Verlauf und den Rand; Bereiche:
  Übersicht blau/violett, Positionen grün, DEXe pink, Pools violett, Swap cyan, Bots türkis (je Art die Farbe ihres
  Symbols: `kind-dca` grün, `kind-order` orange, `kind-gas` cyan, `kind-yield` violett, `kind-harvest` gold,
  `kind-guard` pink), Verlauf orange (`history-card`, `log-card`, neu in `ui.ts`), Solana violett/grün.
  Hintergrund `#080a13` mit farbigen Radialverläufen (ohne `background-attachment: fixed`, das ruckelt beim Scrollen).
- **Reiter-Leiste:** Klassen `tab-<id>` (`ui.ts`), jeder Reiter mit eigener Farbe, der aktive als gefüllte Pille im
  Verlauf. **Schnellknöpfe:** `quick-<icon>` (`ui.ts`, `solana-ui.ts`): Empfangen grün, Senden orange, Tauschen
  violett, Bridge cyan, Browser pink. Hauptknöpfe (`button.primary`) im Verlauf, „Im Bot anlegen“ grün, aktive
  Umschalter/Chips im Verlauf, Swap-Modi cyan, Wallet-Karte als Verlauf mit Gesamtguthaben in Verlaufsschrift, APR im
  Pool-Finder in Verlaufsschrift, Balken Gebühren cyan und Rewards violett/pink, Abzeichen je Tag eigene Farbe,
  Kartenüberschriften mit Farbmarke, Dialoge mit Verlauf, Range-Balken grün/türkis bzw. orange.
- Android: `colors.xml` und die Java-Ansichten (`MainActivity`, `BrowserPane`, `EngineHost`) mit `#080A13`, PWA-Manifest
  und `theme-color` ebenso.
- **Stolpersteine (behoben):** Ein 1-px-Rand an `.segmented` und eine Inline-Farbmarke vor `h2` änderten Höhen; die
  Marke ließ das Dokument der Web-App 6 px scrollen (`test:web` „nur #app scrollt“, gefunden durch Halbieren der
  Regeln). Jetzt Ränder als `box-shadow: inset`, die Marke absolut. **Neue Regeln dürfen keine Höhen ändern**, die
  nicht im Inhalt von `#app` liegen; nach CSS-Änderungen immer `npm run test:web`.
- **Tests:** `npm test` 456, `tsc`, `npm run test:app` ganz grün 182 ✔ („25888 in 1687 Multicall3-Anfragen, 629
  einzeln“; mit dem Stand vor den zwei CSS-Korrekturen oben, die nur Ränder und die Marke betreffen), `npm run
  test:web` 14 ✔ (Endstand), `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise,
  signiert, Zertifikat geprüft. Vorschau mit den Seiten des App-Tests (`scripts/preview-css.mjs`). Nicht am Gerät.

### 1.44.0 (released 19.12.2026 abends, Branch `claude/bold-dirac-3hmh3t`, versionCode 72): alle Farmen von der Chain

Anlass: Meldung **„Supernova werden nur wenige Verträge angezeigt, das kann nicht sein“** und Auftrag „Es müssen von
allen Anbietern alle Pools gefunden werden“. Befund: DefiLlama führt von den 52 Farmen von Supernova nur 5, von
Blackhole 13 von 58, Thena 9 von 96, KittenSwap 4 von 65, Hybra 13 von 67, Pharaoh 6 von 30, Ramses 19 von 45
(Zählung an der Chain, Tabelle in `notes/farming-analyse.md` „Alle Pools aller Anbieter“).

- **Chain-Quelle für sieben weitere DEXe** (`src/gauge-pools.ts`, `src/app/chain-pools.ts`):
  - Algebra-Farmen (`scanAlgebraFarms`, Ziel mit `algebraFarms`): Pool-Liste des GaugeManagers bzw. Voters (Supernova
    `0x19a4…7AE2`, Blackhole `0x59aa…CBf6`, Thena `0x8FBB…0462` mit `pools(i)`; KittenSwap `0xb7F7…88A0` mit
    `0xd41dcbea` → `address[]`), nur Pools der eigenen Factory (`poolByPair` bzw. `customPoolByPair(deployer, …)` je
    Tick-Spacing, sonst übersprungen), Farm über `plugin().incentive()` (virtueller Pool: `rewardRates`,
    `rewardReserves`, `currentLiquidity`, `deactivated`), Bonus mitgezählt, `communityFee` → Anteil der Voter
    (`unstakedFee`, `lpFeeShare`). `GaugeAprs.farm = 'algebra'` (Gebühren zählen in der Farm wie beim MasterChef:
    `farmKeepsFees` in `pools.ts`).
  - Hybra als Classic-Gauge mit Rate am Pool (`rewardAtPool`) und `rewardShare` 0,8 (rHYBR).
  - Pharaoh und Ramses über den Voter (`getAllPools`, `gaugeForPool`, `rewardRate(token)`): Rewards ohne Staken
    (`plain: 'position'`, `rewardsFromChain`).
  - Preise fehlender Token über das Orakel der Wallet (`ChainPools(…, priceOf)`, `addPrices`, je 6 parallel); Mindest-TVL
    dieser Ziele 100 $ (`FARM_MIN_TVL_USD`).
  - `matchLlama`: DefiLlama-Einträge ohne Tick-Abstand (Pharaoh, Ramses, Hybra) werden über den TVL (±50 %) der
    Chain-Zeile zugeordnet, sonst gäbe es Doppel.
- Live (nur lesen, 19.12.2026): Pool-Finder zeigt Supernova 37, Blackhole 42, Thena 31, KittenSwap 9, Hybra 21, Pharaoh
  13, Ramses 19 Pools aus der Chain (Rest: unter 100 $ TVL oder ohne Preis), etwa 9 s.
- Oberfläche: „APR je Range“ mit „In der Farm“, Gebühren-Zeile und „Zusammen“ auch für Algebra-Farmen, Hinweis zum
  Anteil der Voter (`algebraFeeNote`); Reiter DEXe: Karte „…-Farmen“ (`farmsCard`) auch für Supernova, Blackhole,
  Thena, KittenSwap. README (Pool-Finder „Neu in 1.44.0“, Für Entwickler).
- **Positionssuche** (am Code nachgesehen): Algebra-Farmen, Pharaoh und Ramses lassen das NFT im Wallet (Aufzählung
  über den Position-Manager), Hybra über `hybraStakedPositions`, Aero/up. über die Gauges, CAKE über den MasterChef;
  Grenzen bleiben V4 (nur die letzten Blöcke) und Fables (Indexer, Punkt 2).
- **Tests:** `npm test` 456 (neu in `test/gauge-pools.test.ts`: Algebra-Farmen mit Auswahl, Raten, Anteil der Voter,
  Preisen und Merge), `tsc`, `npm run test:app` ganz grün 182 ✔ („25346 in 1595 Multicall3-Anfragen, 616 einzeln“), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert, Zertifikat geprüft. Nicht
  am Gerät.

### 1.43.0 (released 19.12.2026 nachmittags, gebaut auf `claude/tender-franklin-0um5ex`, released auf `claude/bold-dirac-3hmh3t`, versionCode 71): HyperCore-Token, Perps

**Released in der Session danach** (Auftrag mit Keystore „Weiter mit Übergabe und alle offenen Punkte abarbeiten /
Design deutlich optimieren, mehr mit Farben / Alles der Reihe nach“): `npm test` 455, `tsc`, `npm run test:app` **ganz grün
182 ✔** („25112 in 1560 Multicall3-Anfragen, 614 einzeln“), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit
`-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert, Zertifikat geprüft (aus einer sauberen Kopie des WIP-Stands gebaut).

Nächste Lücke der Reihe: **HyperCore-Token außer HYPE und das Perps-Konto.** Befunde an der Chain und an der API von
Hyperliquid (19.12.2026; developers.circle.com war aus der Sandbox nicht erreichbar, deshalb an der Chain nachgelesen):
- **Verknüpfte Token** (`spotMeta`: `evmContract` mit `address` und `evm_extra_wei_decimals`): Systemadresse `0x20` +
  Index auf 38 Stellen (z. B. USDT0 268 → `0x2000…010c`), HYPE weiter `0x2222…2222`. HyperEVM → HyperCore: ERC-20
  `transfer(Systemadresse, Betrag)` (im Ledger ein `spotTransfer` von der Systemadresse); zurück `spotSend` an die
  Systemadresse (Gebühr `nativeTokenFee` 0,00002 HYPE). Dezimalstellen auf HyperEVM = `weiDecimals + evm_extra`
  (UBTC 8, UETH 18, USDT0 6, USOL 9); bei mehr Stellen auf HyperEVM geht nur der Teil in ganzen HyperCore-Einheiten
  (`crossingWei`).
- **USDC:** auf HyperEVM Circles USDC `0xb883…630f`; hin über die CoreDepositWallet `0x6B9E…0A24` (Proxy, Impl
  `0x7537…0da3`, `token()` = USDC): Freigabe genau des Betrags, `deposit(amount, 4294967295)` (Spot; 0 wäre Perps);
  zurück `spotSend` USDC an `0x2000…0000`, dann ruft eine Systemtransaktion `CoreDepositWallet.transfer(user, amount)`
  (gesehen über `eth_getSystemTxsByBlockNumber`; HyperEVMs RPCs zeigen Systemtransaktionen nicht in `eth_getLogs`).
- **Perps:** `clearinghouseState` (`marginSummary.accountValue`, `withdrawable`, `assetPositions`), Übertrag
  `usdClassTransfer` (vom Nutzer signiert, `HyperliquidTransaction:UsdClassTransfer` mit hyperliquidChain, amount,
  toPerp, nonce; Felder aus hyperliquid-python-sdk `signing.py`).
- **Gebaut:** `src/hypercore.ts` (`systemAddress`, `BridgeToken`, `HYPE_BRIDGE`, `bridgeToken`, `crossingWei`,
  `coreAmountOf`, `coreAmountToEvm`, `toCoreTransferData`, `usdcDepositData`, `USD_CLASS_TRANSFER_FIELDS`,
  `usdClassTransferAction`, `parsePerpAccount`, `CoreToken.evmExtraDecimals`). `src/app/hypercore-ui.ts`: Bridge-Karte
  mit Auswahl „Token“ (HYPE, USDC, USDT0, UBTC, UETH, USOL, XAUT0 und jeder verknüpfte Token, den die Wallet auf einer
  Seite hat; Guthaben auf HyperEVM über Multicall3, erst nachdem die Karte einmal gezeigt war: `wantMarket`),
  `toCore`/`toEvm` für alle, Karte `section.hypercore-perps` („USDC zwischen Spot und Perps“, unter der Bridge-Karte,
  sobald Spot oder Perps USDC hat; nur abziehbares USDC aus Perps; offene Positionen nur angezeigt), Zeile
  `li.wallet-perps` („USDC · HyperCore Perps“) in der Wallet, Kontowert im Gesamtguthaben. README-Abschnitt HyperCore.
- **Tests (Stand beim Abbruch, siehe Übergabe oben; `test:app` noch nicht ganz grün durchgelaufen):** `npm test` 455 (neu in `test/hypercore.test.ts`: Systemadressen, Bridge-Token und
  Dezimalstellen, Calldata, Signatur von `usdClassTransfer`, Perps aus der echten Antwort
  `test/fixtures/hl-clearinghouse.json`), `tsc`, `npm run test:app` (neu: USDC 20 ins Perps-Konto mit geprüfter
  Signatur, USDT0 als Test-Token an seiner echten Adresse: 25 an `0x2000…010c`, 10 zurück per `spotSend`, Zeilen in der
  Wallet; Screenshots `26d-hypercore-perps`, `26e-hypercore-usdt0`), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
  Zertifikat geprüft. Kein Fork-Test möglich (HyperCore liegt nicht auf HyperEVM). Nicht am Gerät, nicht mit echtem
  Geld; der USDC-Weg über Circle nur an der Chain nachgelesen, nicht gesendet.
- Im App-Test: ethers beantwortet Nonce-Abfragen innerhalb von 250 ms aus dem Cache (zweite Transaktion desselben
  Schlüssels gleich nach der ersten → „nonce too low“); für HyperEVM gibt es deshalb einen `NonceManager`. Das
  Scrollen zu den Karten des Portfolio-Traders wiederholt sich, wenn die Karte darunter neu gezeichnet wurde.

### 1.42.0 (released 19.12.2026 mittags, Branch `claude/tender-franklin-0um5ex`, versionCode 70): Permit2-Signaturen

Nächste Lücke der Reihe: **Uniswap V4 ETH/WETH-Pools und Permit2-Signaturen statt Freigabe-Transaktionen.**
- **ETH/WETH-Pools begründet weggelassen:** DefiLlama führt am 19.12.2026 genau einen (Ethereum, 64 Tsd. $ TVL,
  0,15 % APY, Kurs fest 1:1); beide Seiten würden als WETH gebucht.
- **Permit2-Signaturen** (gilt für Uniswap V4 und Fables, beide über den UniversalRouter): Die ERC-20-Freigabe an
  Permit2 bleibt eine Transaktion (nur der Betrag); die Freigabe von Permit2 an Position-Manager bzw. UniversalRouter
  ist eine Signatur (`signPermit`, `permit2TypedData` in `src/uniswap-v4.ts`: EIP-712 `PermitSingle`, Domain
  `Permit2` ohne Version, Chain-Id, `PERMIT2`; Nonce aus `allowance(owner, token, spender)`; `expiration` jetzt + 1 h
  `PERMIT2_SIGNATURE_SECONDS`, `sigDeadline` = Frist der Transaktion). Sie geht mit: UniversalRouter-Befehl
  `PERMIT2_PERMIT` (0x0a, `abi.encode(PermitSingle, bytes)`) vor dem Tausch (`swapData` mit `permit`), Position-Manager
  `multicall([permit(owner, single, sig)…, modifyLiquidities])` (`withPositionManagerPermits`; der Permit2Forwarder
  fängt einen gescheiterten Permit ab). Rebalancer: `ensureSpender` gibt die Signatur zurück (Tausch, Tausch beim
  Verringern/Auflösen, Reward-Tausch von Fables, `depositV4`). Trader: `approveV4` gibt `{ hashes, permit }`
  (Nonce: das Größere aus `readTag` und neuestem Block), `swapInPool`, Tausch beim Anlegen, `mintV4`. Gas-Vergleich der
  Wege: `TYPICAL_GAS.permit` 35.000 statt einer zweiten Freigabe.
- **Wallets mit Code** (EIP-7702-Delegation, z. B. derselbe Schlüssel als „Smart Account“ in MetaMask): Permit2 prüft
  die Signatur dann per ERC-1271 über den Code, der kann ablehnen (gefunden auf dem Base-Fork: Die Testschlüssel haben
  auf Base eine Delegation an einen Sweeper, der UniversalRouter meldete `ExecutionFailed(0, "")`). Dann bleibt es bei
  `Permit2.approve` als Transaktion (`accountHasCode`, alle 10 min neu gelesen; im Trader `getCode` je Freigabe).
- **Tests (alle grün):** `npm test` 451 (neu: Signatur, Befehl vorn, `multicall` in `test/uniswap-v4.test.ts`;
  ABI-Snapshot neu mit `multicall` und `permit` des Position-Managers), `tsc`, `npm run e2e:uniswap-v4` (V1–V7; neu:
  `assertSignedPermits` prüft an den Events von Permit2, dass V1 (Bot, 3 Permits) und V5 (App) keine
  `Permit2.approve`-Transaktion senden), `npm run e2e:uniswap-v4-fork` (Base, echte Verträge; Standard Wallet ohne
  Code: 3 Signaturen, Gas 0,00096 ETH; `FORK_7702=1`: 3 Freigabe-Transaktionen), `npm run e2e:fables-fork` ganz grün
  (Robinhood Chain, UniversalRouter mit `minHopPriceX36`: Tausche von Bot und App mit Signatur), `npm run test:app`
  176 ✔ („22211 in 1450 Multicall3-Anfragen, 617 einzeln“), `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease`
  mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät,
  nicht mit echtem Geld.

### 1.41.0 (released 19.12.2026 mittags, Branch `claude/tender-franklin-0um5ex`, versionCode 69): Fables mit nativem ETH

Auftrag (mit Keystore): „Weiter Mit Übergabe / Alles der Reihe nach abarbeiten“. Zuerst die Farmen der Liste:
- **Hydrex** (Base): Algebra Integral (Position-Manager `0xC63E…Ab86`, Farming-Center `0xB781…F261`, Eternal Farming
  `0xdFEB…38D3` mit `numOfIncentives` 0). Der Voter `0xc69E…f17b` führt 440 Pools; oHYDX `0xA113…cB78` (Option, 30 %
  Rabatt gegen USDC) geht nur an ICHI-Vaults und andere ERC-20-Token, die Gauges der 252 Algebra-Pools haben Rate 0.
  250 davon geben alle Gebühren an die Voter (`communityFee` 1000). **Weggelassen.**
- **Alien Base** (Base): Verteiler `0xe98a…7fc4` mit 13 Farmen, alles Bunni-LP-Token (ERC-20). **Weggelassen.**
- **Arrowfarm** (Robinhood Chain): ArrowChef `0x0591…eC55` mit 37 Pools (36 CLM-Vault-Anteile von Arrowfarm, dazu
  „Arrow Steakhouse USDG“). **Weggelassen.**
- Einzelheiten und Zahlen: `notes/farming-analyse.md` (eigene Abschnitte), Skripte `notes/farming-skripte/…/*.cjs`
  (`.cjs`, weil `package.json` `"type": "module"` hat).

Dann die erste Lücke, **Fables-Pools mit nativem ETH** (13 der 88 Pools der Registry, darunter ETH/USDG, der größte
Fables-Pool mit gut 0,5 Mio. $). Befund am Quelltext (github FablesFi/fables, `FablesLedgerV2.sol`,
`FablesNativeETHV2.sol`, über raw.githubusercontent.com): `deposit` ist payable, verlangt `msg.value >= amount0Max` und
gibt das Übrige an den Aufrufer zurück; `withdraw`/`claimFees` zahlen ETH an `to`; `Withdrawn` nennt keine Beträge,
`FeesClaimed` schon. An der Chain: WETH der Robinhood Chain ist aeWETH (Transfer-Events bei deposit/withdraw), die
Gebühr einer Transaktion ist `receipt.fee`, der RPC liefert Guthaben älterer Blöcke.
- **Rebalancer:** Token0 ist WETH (`bookToken`). Neue TxKinds `wrap`/`unwrap`, `RebalanceState.wrapNative` (ETH der
  Operation, noch nicht umgewandelt) und `unwrapped` (für eine Einzahlung umgewandelt). Abziehen/Gebühren bringen ETH
  (gebucht im Budget), die Einzahlung zahlt es als `value` (`depositFables`, `unwrapFor` wandelt nur das Fehlende
  um), der Rest des Hooks wird zurückgewandelt. Umgewandelt wird vor jedem Schritt außer collect, swapReward, mint,
  increase (`KEEP_NATIVE_STEPS`, `keepsNative`), der Tausch eines Rebalance/Compounds nur, wenn er WETH verkauft
  (`stepSwap`); so geht ein Compound der Gebühren in ETH ohne Umweg in die Einzahlung. Beträge: `nativeFlow`
  (Abziehen/Einzahlen über `nativeBalanceChange` in `src/chain.ts`: Guthaben am Block minus am Block davor plus
  Gebühr, nur wenn die Wallet im Block genau diese Transaktion hat; sonst geschätzt mit Warnung; Gebühren aus
  `FeesClaimed`). `finish` geht mit offenem ETH über den Schritt stake (ohne `stakeAfter` beendet er dort nur).
- **Trader** („Position anlegen“): `locateFables` bucht ETH als WETH, `mintFables` wandelt token0 um, zahlt mit
  `value`, wandelt den Rest zurück (genau nach `nativeBalanceChange`); Gas-Schätzung mit `GAS.unwrap + GAS.wrap`.
  Engine-Suche und Pool-Finder lassen ETH-Pools zu, Texte (DEX-Karte, Startzeile des Bots, README) angepasst.
- **Tests (alle grün):** `npm test` 450 (neu `nativeBalanceChange` in `test/chain.test.ts`, Pool-Finder in
  `test/fables.test.ts`), `tsc`, **`npm run e2e:fables-fork`** ganz grün mit neuem Teil (4) (allein mit
  `FABLES_TEIL=eth`): ETH/USDG (alter Hook) aus USDG angelegt, Compound der Gebühren in ETH, Rebalance mit Staken,
  Verringern 50 % und Erhöhen 100 USDG über die Aufträge der App; ETH/PONS (neuer Hook `0x594e…a080`) aus 0,05 ETH
  angelegt und rebalanced; nach jedem Teil änderte sich das ETH der Wallet genau um das Gas ihrer Transaktionen,
  WETH und der andere Token um den gebuchten Rest. Stolperstein des Tests: `anvil_setBalance` auf den PoolManager
  (für Gas beim Impersonieren) überschrieb das ETH der Pools; jetzt wird nur aufgestockt. `npm run test:app` ganz
  grün 176 ✔ („23172 in 1606 Multicall3-Anfragen, 647 einzeln“), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
  Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.40.0 (released 19.12.2026 vormittags, Branch `claude/sleepy-davinci-sfkgpw`, versionCode 68): Alandale

Auftrag: nach 1.39.0 „Was ist noch offen?“ (beantwortet), dann **„Weiter“** → die nächste Farm der Reihe, Alandale.
Befunde an der Chain und am Server: `notes/farming-analyse.md` Abschnitt „Alandale“ (Skripte
`notes/farming-skripte/alandale/`). Eine Sprachnachricht „Pentium 4“ sollte ignoriert werden („Vergiss das Pentium 4“).

- **DEX `alandale`** (Robinhood Chain 4663, gebaut wie Nest): `dexes.ts` (Position-Manager `0xe62a…B5c3`, SwapRouter
  `0x8971…2b35`, Quoter = `SWAP_QUOTER_ADDRESS`, LUTE `0xD1e8…AEeA`; `positionRewards` 'LUTE', `walletRewards`,
  `onePoolPerPair`), `ALANDALE_ADAPTER` = `algebraAdapter` mit `integralPool` und `quoteWithCode`.
- **`RewardServer`** in `src/nest.ts` (Nest verallgemeinert): `NEST_SERVER`, `ALANDALE_SERVER`
  (`GET app.alandale.xyz/api/claim?address=` → `{totalAmount, deadline, signature}` oder `null`, `parseAlandaleClaim`;
  Rewarder `0x8A76…799D`; keine Meldungen, **kein CORS**), `rewardServer(dex)`; `NestRewards(…, server)`.
  Rebalancer: `RebalancerOptions.inBrowser` (Engine setzt es mit `fablesDirect` false): ohne CORS in der Web-App keine
  `NestRewards`, Rebalance/Compound ohne LUTE, Karte nennt den Grund. Trader meldet nur bei `notices`.
- **Pool-Finder:** DefiLlama `alandale-v3` (`BOT_SLUGS`, `DEX_NAMES`, `DEX_PROJECTS`, **`DEX_PREFIXES`** – fehlte
  zuerst, dann fiel jeder Alandale-Pool raus), `nestPoolApr(…, dex)`. Oberfläche: Kachel/Karte (Logo `alandale-v3`
  eingebaut, LUTE mit dem Logo des DEX), Browser mit Wallet für app.alandale.xyz und alandale.xyz (TS und
  `BrowserPane.java`), `Http.java` erlaubt app.alandale.xyz, Wallet-Preise, Rechner-Bot `DEX=alandale`, README
  „Alandale auf der Robinhood Chain“ und „Für Entwickler“.
- **Tests (alle grün):** `npm test` 449 (neu `test/alandale.test.ts` mit 4 Tests), `tsc`, **`npm run e2e:alandale-fork`**
  (neu, Port 8563, Kopie der Robinhood Chain; Unterzeichner im Speicherplatz 0x100 ersetzt, Server nachgespielt:
  Pool WETH/USDG, Rebalance mit 1.000 LUTE abgeholt und getauscht, Compound mit 500 LUTE, Abholen 200 LUTE, keine
  Meldungen an den Server), `FORK_CHAIN=4663 FORK_DEXES=alandale FORK_DEAL=1 npm run fork:anlegen` (300 USDG ±5 %,
  Rest ≈ 0,10 USDG), `npm run test:app` ganz grün 176 ✔ („23125 in 1609 Multicall3-Anfragen, 649 einzeln“; 23
  DEX-Kacheln, 22 Browser-Seiten, Alandale-Karte, Screenshot `23i-dexe-alandale`), `npm run test:web` grün,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
  Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld, nicht mit dem echten Unterzeichner von Alandale (nur
  Lesen am echten Server).
- **Fables-Spiegel:** bis 09:48 UTC weiter nur drei Läufe (00:01 von Hand, 02:32 und 08:30 Zeitplan).

**Offen danach, der Reihe nach:** 1. **Hydrex** (Base, Algebra mit Voter, bei DefiLlama nicht gefunden; Skripte
`notes/farming-skripte/t1/t2`), 2. **Alien Base / Arrowfarm** (nur, wenn eigene NFT-Positionen Rewards bekommen),
3. die Lücken (Liste unter 1.38.0), 4. Zeitplan des Fables-Spiegels mit dem Nutzer besprechen.


### 1.39.0 (released 19.12.2026 vormittags, Branch `claude/sleepy-davinci-sfkgpw`, versionCode 67): Supernova

Auftrag (mit Keystore): **„Weiter mit Übergabe“**, also die Reihe unter 1.38.0, zuerst Supernova. Befunde an der Chain:
`notes/farming-analyse.md` Abschnitt „Supernova CL“ (Skripte `notes/farming-skripte/supernova/`).

- **DefiLlamas APR (bis 85.000 %) erklärt:** Der Adapter teilt die NOVA eines Jahres durch den Wert der Liquidität in
  **einer** Tick-Spanne um den Preis. An der Chain: 52 Farmen, NOVA am Tag gut 200 $ wert; neue Position 1.000 $
  WETH/USDT: ±0,5 % ≈ 2.000 %, ±1,5 % ≈ 1.000 %, ±3,5 % ≈ 500 %, ±10 % ≈ 190 %. NOVA (`0x00Da…0c78`, FDV ≈ 82 Tsd. $)
  hat kaum Liquidität (NOVA/USDT CL200 gut 600 $). Entscheidung: eingebaut, mit Hinweis im Text.
- **DEX `supernova-cl`** (Ethereum): Algebra Integral wie Blackhole (`SUPERNOVA_ADAPTER`, Deployer je Tick-Spacing
  CL1/CL10/CL50/CL200, keine Standard-Pools, `keyedByTickSpacing`), Position-Manager `0x00d5…aaaa`, SwapRouter
  `0x72D6…c8ac`, eigener Quoter (`quoteWithCode`), Farm über `algebra-farming.ts` (`incentiveKeys(pool)`), `farming`
  'NOVA'. Pool-Finder: `FinderPool.narrowReward` (DefiLlamas Wert, nicht in `apy`), `poolDepthGauge` rechnet daraus
  mit der Liquidität am Preis die NOVA im Jahr; `poolRow` zeigt die APR erst danach. Kachel/Karte (Logo
  `supernova-cl` eingebaut, NOVA mit dem Logo des DEX), Browser mit Wallet für supernova.xyz (TS und
  `BrowserPane.java`), Wallet-Preise, Rechner-Bot `DEX=supernova-cl`, README „Supernova auf Ethereum“.
- **Rewards über Aggregatoren (für alle DEXe):** `RebalancerOptions.aggregators` (App: `Engine.aggregators()` mit
  KyberSwap und Velora, Rechner-Bot über `fetch`). `stepSwapReward` nimmt einen Aggregator nur, wenn er mindestens 1 %
  mehr bringt als der Pool des DEX (`AGGREGATOR_REWARD_EDGE`), sonst wie bisher; Freigabe genau für den Betrag.
- **USDT auf Ethereum:** `approveCalls` in `src/app/tx.ts` (Trader, Vaults) setzt eine Rest-Freigabe erst auf 0, wenn
  der Token sonst ablehnt (der Rebalancer konnte das schon).
- **Tests (alle grün):** `npm test` 445 (neu `test/supernova.test.ts`, `test/approve-calls.test.ts`), `tsc`, `npm run
  e2e` (neu Szenario **R**: Test-Aggregator bietet mehr als der Pool AERO/USDC, Tausch darüber, Freigabe danach 0),
  **`FORK_CHAIN=1 npm run e2e:integral-fork`** (WETH/USDT CL10 in der echten Farm, 6.569 NOVA nach 1 h, Rebalance aus
  der Farm, NOVA im Pool getauscht, neue Position wieder in der Farm, NOVA-APR 538 %, Compound nach 12 h 895 NOVA),
  `FORK_CHAIN=1 FORK_DEXES=supernova-cl FORK_DEAL=1 npm run fork:anlegen` (300 USDT ±5 %, in der Farm, Rest ≈ 0),
  `npm run test:app` ganz grün 176 ✔ („23063 in 1594 Multicall3-Anfragen, 645 einzeln“; 22 DEX-Kacheln, 21
  Browser-Seiten, Supernova-Karte, Screenshot `23h-dexe-supernova`), `npm run test:web` 14 ✔,
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
  Zertifikat geprüft. Der Weg über einen echten Aggregator ist nur lokal (Szenario R) geprüft: Auf dem Fork war der
  Pool für 6.569 NOVA gleich gut. Nicht am Gerät, nicht mit echtem Geld.
- **Fables-Spiegel:** bis 09:15 UTC drei Läufe (00:01 von Hand, 02:32 und 08:30 Zeitplan), erwartet wären gut 35.
  GitHub lässt geplante Läufe aus; mit dem Nutzer einen anderen Weg besprechen (siehe 1.37.0).

**Offen danach, der Reihe nach:**
1. ~~**Alandale**~~ (erledigt in 1.40.0) (Robinhood Chain): an der Chain geprüft (`notes/farming-analyse.md` Abschnitt „Alandale“, Skripte
   `notes/farming-skripte/alandale/`): ein Ableger von **Nest** (Algebra-Integral-Pools, Position-Manager
   `0xe62a…B5c3` und Router `0x8971…2b35` ohne Deployer, LUTE über einen „GaugeRewarder“ `0x8A76…799D` mit
   `claim(uint256,uint256,bytes)` gegen die Signatur eines Servers). Einbau wie Nest: `src/nest.ts` auf mehrere
   Server/Rewarder verallgemeinern. Vorher den Server von Alandale finden (vermutlich
   `app.alandale.xyz/api/blaze/claim/claim-data?publicAddress=`, Host in der Umgebung freigeben, CORS prüfen).
   Klein: gut 45 Tsd. $ LUTE im Jahr auf fünf Pools. **Stand (WIP-Commit nach 1.39.0):** Server gefunden
   (`app.alandale.xyz/api/claim?address=`, ohne CORS: Web-App holt keine LUTE ab), DEX `alandale`, Adapter,
   `RewardServer` (Nest verallgemeinert), Pool-Finder, Texte, Logo, Browser, Hosts (Http.java) eingebaut; `npm test`
   445 grün, `tsc` grün. Offen: Unit-Tests für `parseAlandaleClaim`/`ALANDALE_ADAPTER`, Fork-Test auf der Robinhood
   Chain (Rebalance mit LUTE-Abholung, Server nachgespielt wie in `e2e/nest-fork.ts`), `fork:anlegen` 4663 mit
   `alandale`, App-Test (23 Kacheln, 22 Browser-Seiten, Karte), README, Release 1.40.0. **Erledigt in 1.40.0.**
2. **Hydrex** (Base), 3. **Alien Base / Arrowfarm**, 4. die Lücken (Liste unter 1.38.0).

### 1.38.0 (released 19.12.2026 vormittags, Branch `claude/ecstatic-clarke-tgemht`, versionCode 66): Hybra

Auftrag nach 1.37.0: „Was ist noch offen?“, dann **„Alles umsetzen der Reihe nach was offen ist“** (je Farm ein Release, eins
nach dem anderen), zuletzt **„Wir müssen alles sichern und die Übergabe vorbereiten mit den noch offenen Punkten“**: Stand
auf dem Branch gesichert; danach kam der Keystore noch einmal (gleiche Prüfsumme wie der dieser Session): released. Befunde an der Chain: `notes/farming-analyse.md` Abschnitt „Hybra“
(Skripte `notes/farming-skripte/hybra/`, Quelltext aus dem öffentlichen Audit-Repo code-423n4/2025-10-hybra-finance).

- **DEX `hybra`** (`dexes.ts`: Position-Manager `0xcc9E…2568`, SwapRouter `0xbEc2…6426`, Quoter = `SWAP_QUOTER_ADDRESS`,
  HYBR `0x067b…a9C8`, `gaugeReward` 'HYBR', in `keyedByTickSpacing`). `HYBRA_ADAPTER` = Aero-Adapter mit
  `classicGauges` und neuem Feld `hybraGauges`, Quote über `quoteWithCode`. Pools des ersten Aerodrome Slipstream,
  Gauges von Blackhole: `withdraw(id, 0)` zahlt die Rewards beim Entstaken als HYBR aus (rHYBR zu 80 % eingelöst,
  `fixedConversionRate`), Abholen ohne Entstaken über den GaugeManager (`claimRewards(gauge, ids, 0)`), `deposit` wie Aero,
  keine Mindest-Stakezeit, `unstakedFee` 100 % (ungestakt keine Gebühren).
- **`src/hybra.ts`:** `HybraGauges` (`earned` nur als Einzahler lesbar → `asOwnerCall`: Code von Multicall3 per
  State-Override an die Adresse der Wallet, ein `eth_call`; `stakedFor`, `redeemShare`, `manager`), `stakedInGauge`
  (Rechner-Bot), `hybraStakedPositions` (Engine: alle Pools der Factory, NFTs je Gauge, `earned` als Wallet, je 300,
  halbiert bei Ablehnung). Neu `src/multicall3-code.ts` (vorher `e2e/multicall3.runtime.hex`).
- **APR:** `ClassicGaugeReader(provider, clock, hybra)`: Rate und Periode am Pool, Emissionen × 80 %; Gebühren
  ungestakt sofort 0 % (liest `unstakedFee`, misst dann nicht). Pool-Finder: DefiLlama `hybra-v4` (`BOT_SLUGS`,
  `DEX_PROJECTS`), `apyReward` × `HYBRA_REDEEM_SHARE` 0,8, „APR je Range“ mit `plain: 'gauge'`.
- **Oberfläche:** Kachel/Karte im Reiter DEXe (Logo `hybra-v4` eingebaut, HYBR mit dem Logo des DEX), Trader-Text beim
  Staken, Browser mit Wallet für www.hybra.finance und hybra.finance (TS und `BrowserPane.java`), Wallet-Preise,
  Rechner-Bot `DEX=hybra`, README „Hybra auf HyperEVM“.
- **Tests (alle grün):** `npm test` 442 (neu `test/hybra.test.ts` mit 7 Tests), `tsc`, **`npm run e2e:hybra-fork`** (neu,
  Port 8562, Kopie über rpc.hypurrscan.io; die Liste `allPools` der Factory (Speicherplatz 11) wird im Test auf den
  Pool gekürzt, sonst lädt anvil tausende Werte einzeln; Suche findet genau die Position, nach 1 h 3.517 HYBR angezeigt
  und 3.518 abgeholt, Rebalance aus dem Gauge mit HYBR-Tausch, neue Position gestaked, HYBR-APR 342 %, Gebühren 0 %,
  Compound nach 12 h: 21.000 HYBR, Liquidität +0,47 %), `FORK_CHAIN=999 FORK_DEXES=hybra FORK_DEAL=1 npm run
  fork:anlegen` (300 USDC ±5 %, gestaked, Rest ≈ 0,03 USDC), `npm run test:app` ganz grün 176 ✔ („24156 in 1421
  Multicall3-Anfragen, 584 einzeln“; 21 DEX-Kacheln, 20 Browser-Seiten, Hybra-Karte, Screenshot `23g-dexe-hybra`),
  `npm run test:web` 14 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0
  javac-Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit
  echtem Geld. HYBR ist sehr billig (DexScreener 19.12.2026: 0,00018 $; 3.500 HYBR ≈ 0,64 $).

**Offen danach, der Reihe nach** (Auftrag „Alles umsetzen der Reihe nach“):
1. ~~**Supernova**~~ (erledigt in 1.39.0) (Ethereum, `supernova-cl`): APR bei DefiLlama unplausibel (bis 85.000 %), an der Chain prüfen, dann
   einbauen oder begründet weglassen.
2. ~~**Alandale**~~ (erledigt in 1.40.0) (Robinhood Chain, `alandale-v3`, Reward `0xD1e8…AEeA`).
3. **Hydrex** (Base, Algebra mit Voter, bei DefiLlama nicht gefunden; Skripte `notes/farming-skripte/t1/t2`).
4. **Alien Base / Arrowfarm** nur, wenn eigene NFT-Positionen Rewards bekommen (Hinweis: wohl nur ALM-/LP-Token).
5. **Lücken:** Zeitplan des Fables-Spiegels (siehe unten, bis 08:20 UTC nur ein geplanter Lauf um 02:32), Fables-Pools mit
   nativem ETH, Uniswap V4 ETH/WETH-Pools und Permit2-Signaturen, Fork-Test X Layer/Ink, HyperCore-Token außer HYPE,
   Fables-Positionssuche in der Web-App, Meteora (Solana).


### 1.37.0 (19.12.2026 vormittags, Branch `claude/ecstatic-clarke-tgemht`, versionCode 65): KittenSwap

Auftrag nach 1.36.1: **„Weiter“** → die nächste Farm der Reihe, KittenSwap auf HyperEVM. Befunde an der Chain:
`notes/farming-analyse.md` Abschnitt „KittenSwap“ (Skripte `notes/farming-skripte/kitten/`).

- **DEX `kittenswap`** (`dexes.ts`: Position-Manager `0x9ea4…a3E2`, SwapRouter `0x4e73…f736`, Quoter =
  `SWAP_QUOTER_ADDRESS`, KITTEN `0x6182…9364`, Bonus WHYPE; `onePoolPerPair`, `farming` 'KITTEN').
  `KITTENSWAP_ADAPTER` = `algebraIntegralAdapter` wie Thena (nur Standard-Pools, Deployer 0) mit `quote` über
  `quoteWithCode`. Farm über `AlgebraFarming` unverändert (`incentiveKeys(pool)` wie Blackhole).
- **Eigener Quoter für Algebra:** `scripts/quoter/SwapQuoter.sol` hat jetzt `algebraSwapCallback` (Preis aus
  `globalState()`), neuer Code in `src/swap-quoter.ts` (die Callbacks für Uniswap/HyperSwap unverändert; `npm run
  e2e:uniswap` ganz grün, auch „Eigener Quoter rechnet wie der QuoterV2“).
- **Gebühren-APR auf HyperEVM repariert:** Beide RPCs von HyperEVM liefern für jeden Block den neuesten Zustand
  (live geprüft: Multicall3 `getBlockNumber()` an einem Block von vor 30 min gibt den neuesten; Base den richtigen).
  `FeeGrowthReader.pastSample` (seit 1.33.0) nahm deshalb den heutigen Stand als den von vor einer Stunde: Die
  Gebühren-APR von Project X, HyperSwap und Ramses auf HyperEVM war in den ersten Stunden fast 0. Jetzt prüft
  `blockOfCall` (Multicall3 `getBlockNumber()` am alten Block), sonst wird wie früher gemessen.
- **Oberfläche:** Kachel und Karte im Reiter DEXe (Logo `kittenswap-algebra` eingebaut, KITTEN mit dem Logo des DEX),
  Pool-Finder `BOT_SLUGS`/`DEX_PROJECTS`/`DEX_NAMES` (nur Pools mit `apyReward`, wie Thena), Browser mit Wallet für
  app.kittenswap.finance und kittenswap.finance, Wallet-Preise auch aus KittenSwap, Rechner-Bot `DEX=kittenswap`.
- **Tests:** `npm test` 435 (KittenSwap im `dex-adapter.test.ts`, Rückblick mit einem Knoten ohne alte Blöcke,
  Browser-Freigabe), `tsc`, **`FORK_CHAIN=999 npm run e2e:integral-fork`** grün (Position in der echten Farm WHYPE/USDC,
  802 KITTEN nach 1 h, Rebalance aus der Farm mit Tausch der KITTEN über WHYPE/KITTEN, neue Position wieder in der Farm,
  KITTEN-APR 180 %, Compound nach 12 h: 604 KITTEN, Liquidität +0,24 %), `FORK_CHAIN=999 FORK_DEXES=kittenswap
  FORK_DEAL=1 npm run fork:anlegen` grün (300 USDC ±5 %, in der Farm, Rest ≈ 0). Stolpersteine des Forks (HyperEVM
  liefert Live-Zustand): Test-Wallets mit 2,5 Mio. Gas, `_nextId` des Position-Managers (Slot 16) 50 Mio. weiter
  (sonst „Token already farmed“), RPC rpc.hypurrscan.io; der Verkauf des Wals scheiterte zweimal im Plugin des Pools
  (vermutlich ebenfalls Live-Zustand), beim nächsten Lauf nicht. Bei einem roten Lauf zuerst neu starten.
  Nicht am Gerät, nicht mit echtem Geld.
- **Grenzen** (README „KittenSwap auf HyperEVM“): nur die Farm-Pools (Standard-Deployer); Pools eines anderen Deployers
  ohne Farm (z. B. WHYPE/USDC mit gut 1 Mio. $) nicht.
- **Weitere Tests:** `npm run test:app` ganz grün 176 ✔ („24172 in 1436 Multicall3-Anfragen, 592 einzeln“; 20
  DEX-Kacheln, 19 Browser-Seiten, KittenSwap-Karte, Screenshot `23f-dexe-kittenswap`), `npm run test:web` 14 ✔,
  `npm run e2e:uniswap` ganz grün (eigener Quoter wie QuoterV2).

- **Fables-Spiegel:** Der Zeitplan löste bis 07:25 UTC genau einmal aus (02:32 UTC, Erfolg, neuer Root, 1512 Wallets);
  erwartet wären knapp 30 Läufe. GitHub lässt geplante Läufe bei Last aus; die Web-App zeigt dann ältere FABLES als
  „mindestens … Stand hh:mm“. Weiter beobachten (`gh api "repos/hanoi96international-gif/Trading-bot-/actions/workflows/459858030/runs"`);
  falls es so bleibt, mit dem Nutzer einen anderen Weg besprechen (keine Schleifen im Job, die Actions-Regeln
  verbieten Missbrauch als Server).

**Als Nächstes:** die übrigen Farmen der Reihe: Hybra (HyperEVM), Supernova (APR prüfen), Alandale, Hydrex, Alien
Base/Arrowfarm; je Farm Prüfung an der Chain, Fork-Test, Pool-Finder, eigenes Release.

### 1.36.1 (released 19.12.2026 früh, Branch `claude/ecstatic-clarke-tgemht`, versionCode 64): Leiste der Web-App

Meldung nach 1.36.0 mit zwei Fotos der Web-App (iPhone, Version ≥ 1.35.0): **„Das mit der Leiste ist nicht ganz
gelöst“** („es geht nur um die Leiste“). Foto 1: Leiste etwa 150 CSS-px über der Unterkante, Seite läuft darunter
weiter, oben Text hinter der Uhr (der feste Streifen `body::before` fehlte also auch). Foto 2, weiter gescrollt: keine
Leiste mehr im Bild. **Befund (hergeleitet, nicht am Gerät):** iOS ließ nach der Tastatur alle `position: fixed`-
Elemente an der Stelle des Dokuments hängen und verschob sie beim Scrollen mit; was JavaScript misst, war stimmig, die
Korrektur aus 1.35.0 (`barShift`) griff deshalb nicht. **Lösung:** In der Web-App scrollt das Dokument nicht mehr
(`html.web-app`, html/body 100 %, `overflow: hidden`, `overscroll-behavior: none`), die Seite scrollt in `#app`
(`overflow-y: auto`; `body.modal` sperrt es). `pageScroller()`/`scrollPage()` in `src/app/dom.ts` statt
`window.scrollTo`/`scrollY` (ui.ts `render`, `showTab`, Pool-Finder; rwa-ui.ts); in Android unverändert das Dokument.
`watchViewport` setzt das Dokument auf 0 zurück, sobald kein Feld den Fokus hat (iOS schiebt es für ein Feld über der
Tastatur hoch). Leiste und Streifen bleiben `position: fixed` (bei einem Dokument, das oben steht, landen sie richtig,
auch wenn iOS sie wie `absolute` behandelt). `test:web`: nur `#app` scrollt, Leiste nach 600 px Scrollen unten
(Screenshot `web-7-gescrollt`), Streifen oben, verschobenes Dokument kommt zurück, Neuzeichnen hält die Stelle, neuer
Reiter beginnt oben. Nicht auf einem echten iPhone geprüft. Falls die Leiste weiter wandert: Foto mit Version (Optionen
→ App) und was davor getippt wurde.

### 1.36.0 (released 19.12.2026 früh, Branch `claude/ecstatic-clarke-tgemht`, versionCode 63): Nest CL

Auftrag nach 1.35.0: **„Bau achonmal an weiteren Punkten weiter“** → die nächste Farm der Reihe (Nest CL auf HyperEVM),
eigenes Release. Befunde an der Chain und am Server von Nest: `notes/farming-analyse.md` Abschnitt „Nest CL“.

- **DEX `nest-cl`** (`dexes.ts`: Position-Manager `0xEAF5…6250`, SwapRouter `0xaA26…81e9`, QuoterV2 `0xBea2…DFAd`,
  NEST `0x07c5…3035`; `onePoolPerPair`, `positionRewards` 'NEST', neues Feld `DexInfo.walletRewards`).
  `NEST_CL_ADAPTER` = `algebraAdapter` (Algebra 1.x: Mint/Router ohne Deployer) mit `integralPool` (globalState mit 6
  Feldern) und eigenem Quoter (`NEST_QUOTER_ABI`, Struct ohne Deployer, gibt den Preis danach).
- **NEST für die ganze Wallet** (`src/nest.ts`): `NestRewards.owed` = `amount` aus
  `app.usenest.xyz/api/blaze/claim/claim-data?publicAddress=` minus `claimed(user)` am `GaugeRewarder`
  (`0xfF01…22eA`), Antwort 2 min gemerkt, für die Abholung frisch und nur mit ≥ 5 min Frist; `claimCall` ohne
  identifier → `claim(uint256,uint256,bytes)`. Rebalancer: Schritt `unstake` ist bei Nest `claimNest` (Rebalance,
  Compound, Auflösen; „Abholen“ in `stepClaim`), scheitert er, geht der Ablauf ohne weiter; NEST über `swapReward`
  getauscht (`takeWalletRewards`, vorher `takeFablesRewards`). `notifyNest`/`reportToNest`: Hash nach Mint, Erhöhen,
  Verringern und Abholen an `/api/listener/api/transaction-notification/` (wie die Seite von Nest), auch der Trader
  nach „Position anlegen“. `apiGet` aus `EngineOptions.apiRequest` (Android `Http.java`, Web `API_HOSTS`, beide mit
  `app.usenest.xyz`), Rechner-Bot über `fetch`.
- **Oberfläche:** Karte „x NEST (ganze Wallet) · Stand hh:mm“, in den Summen einmal; „APR live“ aus `nestPoolApr`
  (DefiLlama `nest-cl`, „NEST laut DefiLlama (Ø des Pools)“); Text beim Anlegen nennt, ob der Pool seine Gebühren an
  die Voter gibt (`feesToVoters` jetzt auch für Nest); Reiter DEXe mit Kachel und Karte (Logo eingebaut, Slug
  `nest-cl`); Browser mit Wallet für app.usenest.xyz; Pool-Finder `BOT_SLUGS`/`DEX_PROJECTS`; Wallet-Preise auch aus
  Nest-Pools; Rechner-Bot `DEX=nest-cl`.
- **Tests:** `npm test` 434 (neu `test/nest.test.ts` mit echter Antwort des Servers, Nest im `dex-adapter.test.ts`),
  `tsc`, **`npm run e2e:nest-fork`** (neu, Port 8561, HyperEVM-Fork über rpc.hypurrscan.io; Unterzeichner des Rewarders
  im Speicherplatz 0x100 ersetzt, Server nachgespielt): Rebalance mit 1.000 NEST (abgeholt, NEST→WHYPE getauscht,
  neu angelegt, 6 Meldungen), Karte, Compound mit 500 NEST, Abholen 200 NEST ins Wallet; `FORK_CHAIN=999
  FORK_DEXES=nest-cl FORK_DEAL=1 npm run fork:anlegen` (300 USDC ±5 %, Rest 0,10 USDC, Meldung „v3-liquidity“);
  `npm run test:app` ganz grün 176 ✔ („13097 in 1519 Multicall3-Anfragen, 602 einzeln“; 19 DEX-Kacheln, 18
  Browser-Seiten, Nest-Karte, Screenshot `23e-dexe-nest`), `npm run test:web` 13 ✔, `assembleRelease`/`lintRelease`
  mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät,
  nicht mit echtem Geld, nicht mit dem echten Unterzeichner von Nest (nur Lesen am echten Server und `eth_call` des
  Claims aus einer echten Wallet).
- **Grenzen** (README „Nest auf HyperEVM“): NEST gelten je Wallet (ein Compound zieht alle NEST der Wallet in eine
  Position); ohne Antwort des Servers keine Abholung; Gebühren gehen in Pools mit NEST an die Voter.
- **Fables-Spiegel:** Die Actions-API ging in dieser Session (`gh api …/actions/workflows`). Bis 00:01 UTC hatte der
  Zeitplan nie ausgelöst (0 Läufe, Workflow seit 23:25 auf main); einmal von Hand gestartet (`workflow_dispatch`):
  Erfolg, Branch `fables-daten` angelegt (`stream/index.json`: 1509 Wallets). Ob der Zeitplan selbst läuft, in der
  nächsten Session prüfen (`gh api "repos/hanoi96international-gif/Trading-bot-/actions/workflows/459858030/runs"`).

**Als Nächstes:** die übrigen Farmen der Reihe (unter 1.31.0): KittenSwap (HyperEVM), Hybra, Supernova (APR prüfen),
Alandale, Hydrex, Alien Base/Arrowfarm; je Farm Prüfung an der Chain, Fork-Test, Pool-Finder, eigenes Release.

### 1.35.0 (released 19.12.2026 früh, Branch `claude/ecstatic-clarke-tgemht`, versionCode 62)

Gebaut auf `claude/funny-cerf-k015h3` (3 Commits bis 26cc66e, per Fast-Forward übernommen), fertig getestet und
released in der Session auf `claude/ecstatic-clarke-tgemht`. Dort kamen dazu (Auftrag mit Keystore „Weiter mit
Übergabe“, dann ein Foto der Web-App: **„Fehler in App“**, dann „Du hast alle Freigaben die du brauchst“):
- **Reiter-Leiste der Web-App mitten im Bild** (Foto iPhone, Position mit „xAERO-Rewards (staken)“: Leiste bei ~61 %
  der Höhe, links abgeschnitten „ersicht“, darunter die Seite). Ursache (hergeleitet, nicht am Gerät geprüft): iOS
  zoomt bei Feldern unter 16 px (die App hat 15 px) beim Fokus hinein, und nach dem Schließen der Tastatur bleiben
  feste Elemente oft an der alten Stelle. Lösung: `maximum-scale=1` in `web/pwa/index.html` (nur Web-App), 16 px in
  Feldern auf iOS (`@supports (-webkit-touch-callout: none)`, `input.swap-amount` bleibt 28 px),
  `src/app/web-viewport.ts` (`watchViewport` aus `web-main.ts`: misst Leiste gegen `visualViewport`, schiebt sie
  über `--bar-shift-x/-y` nur nach unten zurück, nicht bei Zoom; `body.typing` blendet sie bei offener Tastatur aus;
  `keyboardOpen` = Feld im Fokus und sichtbarer Bereich ≥ 120 px kürzer als `clientHeight`), `html.web-app` mit Platz
  und einem Streifen in `--bg` unter der Statusleiste (das Foto zeigte Text unter der Uhr). Tests:
  `test/web-viewport.test.ts` (5), `test:web` neu „Reiter-Leiste: bleibt unten …“ (verschiebt `visualViewport` per
  Getter-Override). **„xAERO“ ist kein Fehler:** Auf Robinhood Chain, Ink, Ethereum (`0x9e14…29E2`), OP (`0xbdEa…4C54`)
  und Arbitrum (`0x436a…EC82`) heißt Aeros Reward-Token an der Chain „xAERO“ (DexScreener, 19.12.2026); die Karte
  zeigt das Symbol des Tokens (`reward?.symbol`). Auf Base liefern neue Gauges kein `rewardToken()` mehr (revert),
  die App nimmt dort `REWARD_TOKENS` (nicht weiter verfolgt).
- **Graue Logos (AAA1) behoben, soweit es DEXe/Chains betrifft:** `scripts/dex-logos.mjs` baut jetzt auch up.,
  Ramses (`ramses-cl-v2`), Fluxion, Project X, HyperSwap, Fables, Orca, Raydium (`DEX_EXTRA_LOGOS`) und die Chains
  X Layer, HyperEVM (`hyperliquid`), Solana (`CHAIN_EXTRA_LOGOS`) ein; `dexLogoUrl`/`chainLogoUrl` nehmen sie,
  `ADDRESS_LOGOS` gibt UP, RAM und FABLES das Logo ihres DEX. App-Test prüft, dass alle 18 DEX-Kacheln `data:`-Logos
  haben. Ob am Gerät auch Token-Logos grau sind, ist ungeklärt (Foto fehlt).

Aufträge nach 1.34.0 (Session davor), der Reihe nach:
Aufträge nach 1.34.0, der Reihe nach:
1. Foto einer Aero-Karte im Pool-Finder (O/USDC CL200 mit „APR je Range“): **„Alles muss so aussehen wie das“**.
2. „Die Logos sind immer noch grau / Bitte in die offenen Punkte aufnehmen“ (aufgenommen als AAA1, nicht behoben).
3. Foto der Web-App (iPhone) mit einer gestakten Fables-Position USDG/NVDA: „Offene AERO-Rewards · gerade nicht lesbar“
   mit Aero-Logo, „APR live –“. Dann „Finde einen Weg das auch für iOS umzusetzen“, „Fables-Karte reparieren und
   1.35.0 bauen“, **„Fables muss immer lesbar sein“**, zuletzt „Alles sichern und Übergabe aktualisieren“.

**Gebaut (alles im Branch, Commits 0b4faf5 und folgende):**
- **APR je Range für jeden Pool:** `src/app/range-reader.ts` (`RangeReader`: liest für die gezeigten Karten ohne `gauge`
  im Hintergrund Preis, Tick-Spacing und Liquidität am Preis, je 4 parallel, 10 min gemerkt; nicht für Aero/up. ohne
  Chain-Daten, Solana und Pools ohne Bot-DEX), `Trader.poolDepth` (über `locate` wie „Im Bot anlegen“, `liquidity()`
  bzw. `StateView.getLiquidity`, Preise über das Orakel), `poolDepthGauge` in `src/gauge-pools.ts` (Liquidität je
  Breite wie `gaugePoolNumbers`, `GaugeAprs.plain` `'position'` bzw. `'farm'`). Zeilen „Gebühren“, „Rewards (PHAR/RAM/
  Merkl)“ bzw. „In der Farm (BLACK/THE)“, „Zusammen“, Hinweis „Gilt nur, solange der Preis in der Range bleibt …“,
  Platzhalter `.range-aprs.pending`; „Im Bot anlegen“ zeigt die erwartete APR. Fehler behoben: `feesPerDay` nahm ohne
  `apyBase` die ganze APR (mit Rewards), jetzt `apy − apyReward`. Live (nur lesen) plausibel für Uniswap, PancakeSwap,
  SushiSwap, Camelot, HyperSwap, Pharaoh (PHAR), Ramses (RAM), Blackhole/Thena (Farm).
- **Fables-Karte:** Rebalancer setzt bei Fables immer `rewardSymbol` (FABLES) und nimmt die FABLES-Adresse in
  `tokenAddresses` (Logo, Preis); neue Felder `PositionView.rewardsAtLeast`, `rewardsAsOf`, `rewardsNote`. Karte:
  „x FABLES (ganze Wallet) · Stand hh:mm“, bei älterer Abrechnung „mindestens …“, sonst der Grund statt „gerade nicht
  lesbar“. `openTotal` und `walletHoldings` zählen die FABLES der Wallet nur einmal. „APR live“ einer gestakten
  Fables-Position aus dem Pool-Finder (`fablesPoolApr` in `pools.ts`: DefiLlama, ein Pool je Paar, am 18.12.2026 geprüft
  24 Pools ohne Doppel), Zeile „FABLES laut DefiLlama (Ø der Range)“, auch Kurzliste und Schalter Erträge
  (`earningNow`, `fablesApr` in `ui.ts`).
- **FABLES in der Web-App (iOS) und immer lesbar:** S3 (`fables-proofs.s3.amazonaws.com`) erlaubt CORS nur für
  `https://www.fables.fi` (geprüft). Deshalb `scripts/fables-spiegel.mjs` + `.github/workflows/fables-spiegel.yml`
  (alle 15 min, Minuten 4/19/34/49; teilt die Datei nach dem ersten Byte der Adresse in 256 Teile `stream/<xx>.json`
  plus `stream/index.json`, nur bei neuem Root; pusht mit `GITHUB_TOKEN` einen einzelnen Commit mit `-f` auf den Branch
  **`fables-daten`**). Live: 1508 Wallets, 2,0 MB, Teile 8–12 KB. raw.githubusercontent.com hat CORS `*`.
  `FablesStream(provider, fetchJson, now, keepMs, sources)`: Quellen `'fables'` (S3) und `'mirror'`
  (`fablesMirrorUrl(account)`); Android und Rechner-Bot S3, dann Kopie; Web-App nur Kopie (`EngineOptions.fablesDirect`
  false in `main.ts`, `apiRequest` jetzt auch in der Web-App; `findFables` fragt den Indexer dort nicht).
  Rückfall: höchster Stand einer älteren Datei oder des gemerkten Blatts (`BotState.fablesProof`, `KeptStreamLeaf`,
  gespeichert bei neuem Root), wenn der Stream dessen Root in der letzten Woche gebucht hat (`posted`: Index aus den
  Stunden seit `asOf` ± 2) → `atLeast`, kein Claim (Claim nur mit einem der 3 neuesten Roots, `CLAIM_ROOT_DEPTH`).
  Hosts: `raw.githubusercontent.com` in `API_HOSTS` (`web-platform.ts`) und `Http.java`. Texte in `ui.ts` (DEX-Karte)
  und README angepasst.

**Geprüft (Endstand 1.35.0):** `tsc`; `npm test` 429; `npm run test:app` ganz grün 176 ✔ (88 Prüfungen, „12174 in
1371 Multicall3-Anfragen, 572 einzeln“; neu u. a. Uniswap V3 auf der Test-Chain mit „APR je Range“, Screenshot
`13j-pool-uniswap-range`, und die eingebauten DEX-Logos); `npm run test:web` 13 ✔; `assembleRelease`/`lintRelease` mit
`-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert, Zertifikat geprüft. Spiegel-Skript live gegen
S3 (Session davor). Nicht am Gerät, nicht mit echtem Geld; die Korrektur der Reiter-Leiste nicht auf einem echten
iPhone (nur Chromium mit nachgespieltem `visualViewport`).

**Nach dem Release offen:**
1. **Branch `fables-daten` prüfen** (seit 1.36.0 da, siehe dort). Der Workflow läuft erst von main aus (Zeitplan nur auf dem Standard-Branch):
   `git ls-remote origin fables-daten` und
   `https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/fables-daten/stream/index.json`. Die
   Actions-API ist für diese Sessions gesperrt („not permitted through this proxy“): Läufe sieht nur der Nutzer
   (Reiter Actions). Falls der Push des Jobs scheitert: Settings → Actions → General → Workflow permissions „Read and
   write“ (die Datei fordert `contents: write` an). Bis der Branch da ist, zeigt die Web-App den Grund statt FABLES.
   Öffentliche Repos: Zeitpläne stoppen nach 60 Tagen ohne Aktivität im Repo.
2. Nicht gebaut: **Fables-Positionssuche in der Web-App.** Idee: derselbe Job liest die ERC-6909-`Transfer` der 13
   Hooks (`Transfer(address,address,address,uint256,uint256)`, `to` und `id` indiziert) und schreibt je Wallet die
   Range-Nummern (`ranges/<xx>.json`), die App prüft jede an der Chain wie die Kandidaten des Indexers. Gemessen:
   Robinhood Chain ≈ 0,106 s je Block, Stream seit 2026-10-20 (erster Root), also ≈ 48 Mio. Blöcke ≈ 480 Abfragen
   `eth_getLogs` zu 100.000 Blöcken für den ersten Lauf, danach eine je Lauf. Die Messung des ganzen Laufs hat der
   Nutzer abgebrochen (dauerte zu lange); nicht weiter verfolgt.
3. ~~Nest CL~~ (in 1.36.0), dann die übrigen der Reihe (unter 1.31.0).

**Umgebung (neu in dieser Session):** Die Session lief zuerst in der Umgebung „Default“ ohne freigegebene Hosts (die
früheren Umgebungen „Trading-bot-“ gab es nicht mehr). Neu angelegt: persönliche Umgebung **„Trading-bot-“**
(`env_01GqHDCoghTmmiFiPFwmzr1Y`) mit dl.google.com, icons.llamao.fi, yields.llama.fi, mainnet.base.org,
base-rpc.publicnode.com, rpc.mainnet.chain.robinhood.com, api.dexscreener.com, www.fables.fi und (für Nest CL)
rpc.hyperliquid.xyz, rpc.hypurrscan.io, blaze.nest.aegas.it, app.usenest.xyz, docs.usenest.xyz, usenest.xyz.
Werkzeuge von Hand nach `/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6, `maven-mirror.gradle`,
`xlint.gradle`), `npm ci`, `android/local.properties`, `e2e/vorbereiten.sh` (zusammen etwa 5 min). Keystore aus
dem Upload dieser Session im Scratchpad (`keys/`).

### Auftrag „alle Pool-Karten so ausführlich wie Aero“ (Befund vor dem Bau, umgesetzt oben)

Befund: Die Tabelle hatten nur Pools mit `gauge` (Chain-Quelle: Aero, up., CAKE-Farmen; Fables über `fablesGauge`).
Uniswap V3/V4, SushiSwap, PancakeSwap ohne Farm, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, Ramses, Fluxion,
Project X, HyperSwap (aus DefiLlama, KyberSwap, GeckoTerminal, Merkl) hatten sie nicht (Screenshot `13-pool-finder`).

### 1.34.0 (released 18.12.2026 nachts, Branch `claude/funny-cerf-k015h3`, versionCode 61): Fables

Den Branch `claude/wizardly-maxwell-lyk1it` (Fables, 3 Commits bis 18340b9) in 1.33.0 gemergt (Commit d387f46).
Konflikte: `src/pools.ts` (`GaugeAprs.farm` `'masterchef' | 'fables'`, `lpFeeShare` und `flatApr` beide behalten),
`CLAUDE.md`, `notes/farming-analyse.md`. Geprüft: `rangeAprBox` (Fables ohne „Zusammen“, eigener Hinweis), `farmsCard`
(nur Aero, up., PancakeSwap), `enrich` (Fables kommt aus DefiLlama), `stakedApr` (Fables: nur FABLES, die Gebühren
gestakter Anteile gehen an die Voter). Ergänzt: README „Für Entwickler“ (Fables, Fork-Test), Fables in der Tabelle der
DEXe des Rechner-Bots, App-Test (18 DEX-Kacheln, 17 Browser-Seiten, Karte von Fables im Reiter DEXe, Screenshot
`23d-dexe-fables`). Inhalt von Fables: Abschnitt „WIP Fables“ unten und README „Fables auf der Robinhood Chain“.

**Tests:** `tsc`, `npm test` 419, `npm run e2e:fables-fork` ganz grün auf dem zusammengeführten Stand (USDG/cbBTC:
angelegt, gestaked, Rebalance mit Rest 0,0496 USDG; USDG/GLD alter Hook: Compound, Rebalance, Abholen, Verringern
50 %, Erhöhen 100 USDG; FABLES-Claim 58,19 FABLES einer Wallet aus der Beweis-Datei), `npm run test:app` ganz grün
176 ✔ (88 Prüfungen, „21709 in 1408 Multicall3-Anfragen, 600 einzeln“), `npm run test:web` 12 ✔,
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld. **Grenzen** (README): Pools mit nativem ETH nicht; FABLES
gelten je Wallet für alle Fables-Positionen; Web-App ohne FABLES-Claim und ohne Suche; `/api/staked-apr` nicht
eingebaut.

### Fables: Stand des Branches `claude/wizardly-maxwell-lyk1it` vor dem Merge (in 1.34.0 released)

Auftrag (mit Keystore): „Weiter / Alles der Reihe nach abarbeiten“, also die Farmen aus `notes/farming-analyse.md`
einzeln, jede mit eigenem Release, zuerst **Fables** (Robinhood Chain). Danach „Alles sichern und Übergabe
aktualisieren“ (dieser Stand). Fakten zu Fables (Adressen, Ablauf, Quellen) stehen in `notes/farming-analyse.md`
unter „Befunde an der Chain“ und im Kopf von `src/fables.ts`.

**Gebaut** (Commit 21e540e und folgende):
- `src/fables.ts`: Hook-Liste (9 alte mit `stake` aus 4 Argumenten, 4 neue mit 5), `rangeIdOf`, `positionLabel`
  (Range-Nummern haben bis 78 Stellen; Anzeige „#956193…77f9“), Calldata (deposit, withdraw, claimFees, stake,
  unstake, Stream-Claim), `FablesLedger` (Range über `rangeKey` der Hooks, Anteile, gestaked, Gebühren, Claim-Gebühr,
  `earning` über das Ballot-Gate, Registry 10 min), `FablesStream` (Beweis-Datei von S3, ein Abruf für alle Positionen
  je `fetchJson`, Wurzel muss unter den letzten 3 am Stream sein).
- DEX `fables` in `dexes.ts` (`ledgerDex`, `v4Dex`, Verträge von Uniswap V4 auf 4663, `gaugeReward` FABLES),
  `FABLES_ADAPTER` = Uniswap-V4-Adapter. Rebalancer: Zweige für Abziehen (entstakt selbst), Gebühren abholen,
  Einzahlen über den Hook (Freigabe an den Hook), Staken, FABLES abholen und tauschen (ohne Beweise: Protokoll „bleiben
  auf fables.fi abholbar“), Erhöhen/Verringern/Abholen. Positionsnummer ist die Range-Id (Rechner-Bot: `POSITION_ID`
  dezimal oder 0x-hex).
- **Uniswap V4 allgemein:** dynamische Gebühr eines Hooks (StateView meldet 0) aus einem dritten, kleinen Kurs
  (`impliedFeePips`); vorher stimmte das Verhältnis beim Tausch nicht (Rest 3,3 % statt ≈ 1,65 %).
- Engine: Positionssuche über den Indexer von fables.fi (nur wenn die Wallet auf 4663 schon Transaktionen hat, jede
  Range an der Chain geprüft); nur Android und Rechner-Bot (`EngineOptions.apiRequest`), nicht die Web-App (kein CORS).
  `Http.java` erlaubt fables-proofs.s3.amazonaws.com und www.fables.fi.
- Trader („Position anlegen“): Pool aus der Registry, ETH-Pools abgelehnt, Einzahlen und Staken; Id aus dem
  `Deposited`-Event.
- Pool-Finder: DefiLlama-Projekt `fables`, APR je Range = `apyReward` für jede Breite (`fablesGauge`, `flatApr`),
  Hinweis auf Fee Credits; „Zum Pool“ → `www.fables.fi/deposit/<poolId>`. DEX-Karte, Browser mit Wallet für
  www.fables.fi (BrowserPane-Menü), README-Abschnitt „Fables auf der Robinhood Chain“.
- Fix: Prüfsumme der FABLES-Adresse in `dexes.ts` (getAddress warf), neuer Test „every address of dexes.ts is a valid
  address“.

**Geprüft:** `tsc`, `npm test` 417 (neu `test/fables.test.ts` mit 9 Tests und Fixture `fables-stream.json`,
`impliedFeePips`, Adressen). **Fork-Test** `npm run e2e:fables-fork` (Port 8559, Robinhood-Fork über
rpc.mainnet.chain.robinhood.com, Token vom PoolManager per Impersonation) **ganz grün** (etwa 5 min):
(1) USDG/cbBTC, neuer Hook: Trader legt 300 USDG ±3 % an und staket (Rest ≈ 5 USDG, wie bei Uniswap V4 durch das
Band von ±0,05 %), Rechner-Bot rebalanced mit Tausch, Nachlegen und Staken (Rest 0,05 USDG), Beobachten-Lauf;
(2) USDG/GLD, alter Hook: ungestaked angelegt, Compound der Gebühren (claimFees, Anteile +0,06 %), Rebalance mit
Staken; (2b) im Prozess: Abholen ohne Erträge (gestaked und ohne FABLES im Stream: Meldung „keine offenen Erträge“),
Verringern um 50 % (Rest bleibt gestaked), Erhöhen mit 100 USDG (Tausch, Einzahlen, Nachlegen, wieder gestaked);
(3) FABLES-Claim einer echten Wallet aus der Beweis-Datei (1508 Wallets), Betrag wie von der App gerechnet.
Im Test korrigiert: Der Wal braucht 400 GLD, und der Rest nach einem Rebalance zählt den Rest des Compounds davor mit
(der Bot führt ihn als eigenen Rest weiter).

**Offen, der Reihe nach:**
1. ~~Fork-Test~~ (grün; Aufruf: `NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=/opt/conan-tools/tools:$PATH
   npm run e2e:fables-fork`).
2. README „Für Entwickler“ (Fables-Aufbau, Fork-Test), `npm run test:app` (eine DEX-Kachel und eine Browser-Seite mehr:
   Zählungen im App-Test anpassen), `npm run test:web`, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`,
   Release 1.33.0 (versionCode 60) mit Zertifikatsprüfung, vorher `git fetch origin main` und `git branch -r`.
3. Grenzen (in README und Antwort nennen): Pools mit nativem ETH nicht; FABLES gelten je Wallet für alle
   Fables-Positionen (dieselbe offene Summe kann an mehreren Karten stehen); Web-App ohne FABLES-Claim und ohne Suche;
   der Endpunkt der echten APR (`/api/staked-apr`) ist nicht eingebaut.
4. Danach die nächste Farm: Nest CL (HyperEVM), siehe Reihenfolge unter 1.31.0.

**Umgebung:** Setup-Skript lief (`/opt/conan-tools`); `npm ci`, `android/local.properties` und `e2e/vorbereiten.sh`
von Hand. Erlaubt u. a. www.fables.fi, api.openchain.xyz, rpc.mainnet.chain.robinhood.com; **nicht** fables.fi (ohne
www) und icons.llamao.fi (Fables-Logo fällt auf Buchstaben zurück). Keystore im Scratchpad dieser Session (`keys/`),
in einer neuen Session weg.

### 1.33.0 (released 18.12.2026 nachts, Branch `claude/funny-cerf-k015h3`, versionCode 60): PancakeSwap so ausführlich wie Aero

Auftrag (mit Keystore): „Weiter mit Übergabe und alles der Reihe nach abarbeiten“, also Punkt 3 des Abschnitts unten
(„Pancake wird nicht so ausführlich angezeigt wie aero“, alle vier Stellen).

- **Pool-Finder:** `scanChefPools` liest `slot0` ganz (`PANCAKE_POOL_ABI`, Wort 5 `feeProtocol`, Rückfall auf zwei
  Felder) → `GaugePoolRead.lpFeeShare` (`feeShareOf`; live 18.12.2026: 31 Farmen 0,68, 13× 0,66, 10× 0,67, wie die
  Startwerte in `PancakeV3Pool.initialize`; am Quelltext geprüft: `feeAmount * feeProtocol / 10000`, 16 Bit je
  Richtung). `gaugeFinderPools` setzt bei Chef-Pools `fee` und `gauge.lpFeeShare`; Pille `feeLabel` zeigt CL… nur bei
  `keyedByTickSpacing`. `PoolFinder.loadScreener` fragt nach dem Lesen der Chain DexScreener (`farmScreenerPools`,
  `ScreenerPool` mit `lpFeeShare`, 2 Abfragen für 54 Farmen; ohne Antwort die Zahlen der letzten Antwort), `compose`
  nimmt `got.screener` gleich nach `got.chain`; `enrich` rechnet `apyBase` einer Chain-Entry aus `feesUsd1d` und dem
  TVL der Chain. `lpShare(dex, fee)` (Startwerte) für GeckoTerminal und den DexScreener-Weg der ETF-Pools bei
  PancakeSwap. „APR je Range“: Zeile **„Zusammen“** (`tr.range-apr-total`) bei Chef-Pools, Hinweis zum Anteil des
  Protokolls. Live geprüft: 54 Farmen, alle mit Volumen und Gebühren-APR.
- **Positionskarte:** `stakedApr`/`earningApr` in `ui.ts` (MasterChef und Algebra-Farm: Rewards + Gebühren, wie
  `perDayUsd` im Rebalancer), für „APR live“, die Kurzliste und den Schalter in `earningsBox`.
- **Gebühren-APR ohne Wartezeit** (für alle DEXe ohne Tapes, gewählt Möglichkeit (a) unten): `FeeGrowthReader` sucht
  beim ersten Lesen eines Pools im Hintergrund (`lookingBack`, `settled()` für Tests) `feeGrowthGlobal` von vor
  3600/1200/660 s (Blockzeit aus zwei Block-Köpfen 1000 Blöcke auseinander; Alter nach der Uhr der Chain); Lesefunktion
  `FeeGrowthRead(pool, blockTag?)`, `PoolContract` mit `AtBlock`, `UniswapV4.feeGrowth(poolId, blockTag?)`. Live
  18.12.2026 (Zustand älterer Blöcke): mainnet.base.org, base-rpc/bsc-rpc/avalanche-c-chain-rpc.publicnode.com,
  mainnet.optimism.io, mainnet.unichain.org ≥ 60 min, arb1.arbitrum.io 30 min, ethereum-rpc.publicnode.com 12 min,
  polygon-bor-rpc.publicnode.com und rpc.mainnet.chain.robinhood.com keine (dort misst die App wie bisher). HTTP 403
  und „missing trie node“ pausieren einen RPC im `PostRpcProvider` nicht. Hinweistext `FEE_APR_PENDING`.
  Möglichkeit (b) (älteste Probe im Zustand speichern) ist nicht gebaut.
- **Reiter DEXe:** `farmsCard(dex)` (`section.dex-farms`) für Aero, up. und PancakeSwap aus den Chain-Pools des
  Pool-Finders: Zahl, Rewards am Tag in Dollar, Chain(s), die drei besten Pools ab 100 Tsd. $ TVL nach APR einer neuen
  Position 1.000 $ ±1,5 % (Farm: CAKE + Gebühren, Aero: gestaked) mit „Anlegen“ (`createFromFinder`). Text der
  PancakeSwap-Karte nennt den Anteil des Protokolls.
- README: Pool-Finder „Neu in 1.33.0“, CAKE-Farm (APR, Pool-Finder, Reiter DEXe), Uniswap V3 (Gebühren-APR), Für
  Entwickler.

**Tests:** `tsc`, `npm test` 408 (neu: Protokollgebühr und `fee` in `test/gauge-pools.test.ts`, „CAKE farms … from
DexScreener“ in `test/pool-sources.test.ts` mit echter Antwort `test/fixtures/dexscreener-bsc-farms.json`, „a sample of
the past“ in `test/dex-adapter.test.ts`), `npm run test:app` ganz grün 176 ✔ (88 Prüfungen, „21673 in 1402
Multicall3-Anfragen, 596 einzeln“; neu: Karte „Pools mit Gauge (AERO)“ im Reiter DEXe mit „Anlegen“, Screenshot
`22a-dexe-aero-gauges`; PancakeSwap-Karte nennt den Anteil des Protokolls), `npm run test:web` 12 ✔,
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
Zertifikat geprüft. Live (nur lesen): Pipeline Chain → DexScreener → Merge für alle 54 Farmen; Rückblick der Gebühren
auf BSC (USDT/WBNB 0,05 %: ≈ 548 $/Tag, DexScreener netto 514 $), Base und Polygon (ohne). Nicht am Gerät, nicht mit
echtem Geld; die PancakeSwap-Karte im Reiter DEXe nicht im App-Test mit Zahlen (die Test-Chain hat keine BNB Chain),
nur die gleiche Karte für Aero.

**Umgebung:** Setup-Skript lief (`/opt/conan-tools`, `node_modules`, `local.properties`, e2e-Artefakte waren da).
Keystore aus dem Upload dieser Session im Scratchpad (`keys/`).

### Aufträge nach 1.32.0 (Befund und Plan; Punkt 3 in 1.33.0 umgesetzt, Fables im parallelen Branch)

Aufträge nach 1.32.0: „Weiter“ (nächste Farm der Reihe: Fables), dann **„Pancake wird nicht so ausführlich angezeigt
wie aero“** (Rückfrage beantwortet: **alle vier Stellen**: Pool-Finder (Pool-Karten), Positionskarte, Reiter DEXe,
Bot-Protokoll/Verlauf) und „Ist eine Tageskarte um 01:01 wirklich genug? Was ist, wenn sie mitten am Tag einen super
Einstieg ergibt?“ (gemeint: der Portfolio-Trader). Dann „Sofort alle sichern“ und „Übergabe aktualisieren“: kein Code
geändert, nur Notizen; **Reihenfolge danach: erst PancakeSwap (eigenes Release 1.33.0), dann Fables.**

**1. Fables analysiert** (Commit f26e907, nur Notizen): `notes/farming-analyse.md` Abschnitt „Fables (Robinhood
Chain)“ mit allen an der Chain geprüften Adressen, Selektoren, Gas und dem Claim über Merkle-Beweise; Skripte in
`notes/farming-skripte/fables/`. Kurz: Uniswap-V4-Pools mit Fables-Hook (dynamische Gebühr), Anteile einer Range im
Hook (ERC-6909, `deposit`/`withdraw`/`withdrawAndClaim`/`stake`/`unstake`), FABLES über stündliche Merkle-Roots am
Stream-Vertrag, Beweise nur auf S3 (`fables-proofs.s3.amazonaws.com`) **ohne CORS** (die Web-App kann sie nicht lesen;
Android über `Http.java` schon). Einbau noch nicht begonnen.

**2. Tageskerze beim Portfolio-Trader** (Messung in `notes/portfolio-intraday/`, README mit Tabellen, Skript
`intraday.ts`, Kerzen-Loader `fetch.mjs`): Regel der App über 4-h- (ab 2024-09) und 1-h-Kerzen (ab 2026-05), Prüfung am
Tagesende (wie die App) gegen jede Kerze und „im Tag nur kaufen“. Mit 0,3 % je Seite: Ruhig 4 h 33,2 % (täglich) gegen
22,8 % (alle 4 h) und 29,8 % (nur kaufen); Normal 46,0 gegen 42,5 und 47,7. Ohne Kosten wäre „alle 4 h“ bei Normal
besser (72,0 gegen 59,5), die Kosten fressen das auf. **Entscheidung: bleibt bei einer Prüfung am Tag**, keine
Änderung am Bot. Die Antwort an den Nutzer steht in der Session (Tabellen aus der README); in einer neuen Session
nur nachreichen, falls er fragt.

**3. PancakeSwap so ausführlich wie Aero** (Befund, noch nichts gebaut):
- **Pool-Finder:** DefiLlama führt **keine** PancakeSwap-V3-Pools auf BNB Chain (nur Ethereum 41, Base 38, Arbitrum
  26; auf BSC nur V2 `pancakeswap-amm`). Die 54 CAKE-Farmen kommen nur aus der Chain-Quelle (`scanChefPools`) und haben
  deshalb kein Volumen, keine Gebühren/Tag, kein Volumen/TVL, kein Ø 30 Tage, keinen Verlauf, und in „APR je Range“
  fehlt die Zeile Gebühren („Die Gebühren misst die App hier nicht.“). Die Gebühren-Pille zeigt **„CL10“** statt
  „0,05 %“ (`gaugeFinderPools` setzt `tickSpacing`, nicht `fee`; `feeLabel` in `poolRow` nimmt zuerst `tickSpacing`);
  ohne `fee` findet auch `betterPool` (pools.ts) die Farm nicht. **Plan:** `fee: read.fee` für Chef-Pools setzen,
  `feeLabel` CL… nur für `keyedByTickSpacing`; nach dem Lesen der Chain die Farmen bei DexScreener nachschlagen
  (`dexscreenerPoolUrls`/`parseDexscreenerPools` in `pool-sources.ts`, 54 Pools = 2 Abfragen, api.dexscreener.com ist
  in `Http.java` und `API_HOSTS`, CORS `*`), als eigene Liste nach `got.chain` in `compose` (pool-finder.ts);
  `enrich` füllt `volumeUsd1d`, `feesUsd1d`, `apyBase`, `gauge.feesUsdYear` (apyBase besser aus `feesUsd1d` und dem
  TVL der Chain rechnen, nicht DexScreeners). **Gebühren netto:** PancakeSwap V3 gibt einen Teil an das Protokoll ab;
  live gelesen am Pool USDT/WBNB 0,05 % (`0x36696169C63e42cd08ce11f5deeBbCeBae652050`): `slot0` Wort 5 (`feeProtocol`,
  uint32, je 16 Bit für token0/token1) = `0x0d480d48` = 3400/3400. Laut Erinnerung an PancakeV3Pool.sol ist der Anteil
  `feeProtocol / 10000` (also 34 % ans Protokoll, 66 % an die LPs); **vor dem Einbau am Quelltext prüfen**
  (raw.githubusercontent.com, pancakeswap/pancake-v3-contracts, projects/v3-core/contracts/PancakeV3Pool.sol). Dafür
  in `scanChefPools` das Wort 5 der slot0-Antwort lesen (neues Feld an `GaugePoolRead`).
- **Positionskarte:** Der große APR („APR live“, `slotCard`) nimmt bei `earning === 'aero'` nur `current.aero`, bei
  einer gefarmten PancakeSwap-Position also nur CAKE; `earningsBox` rechnet dort richtig CAKE + Gebühren
  (`farmApr`). Angleichen.
- **Protokoll:** Der Fork-Test (`npm run e2e:pancake-farm-fork`, lief grün) zeigt „APR jetzt: CAKE-Rewards (in der
  Farm) 211 %, Handelsgebühren unbekannt“: `FeeGrowthReader` (apr.ts) misst erst nach 10 min (Proben nur im Speicher,
  nach jedem Neustart von vorn); Aero hat die Pool-Tapes sofort. Möglichkeiten: (a) eine Probe aus der Vergangenheit
  lesen (`eth_call` mit älterem Block): live geprüft, **bsc-rpc.publicnode.com** beantwortet bis etwa 5000 Blöcke
  zurück (≈ 37 min), darüber „Archive requests require a personal token“; **bsc-dataseed.bnbchain.org** nur etwa 100
  Blöcke („missing trie node“); also nur als Versuch mit Rückfall auf das Messen; (b) die älteste Probe im Zustand der
  Position speichern (übersteht einen Neustart); (c) die 24-h-Gebühren aus dem Pool-Finder als Startwert. Noch nicht
  entschieden; (a) oder (b) gelten für alle DEXe ohne Tapes (Uniswap, Sushi, …).
- **Reiter DEXe:** `dexCard` ist für alle DEXe gleich (Chains, Merkmale, Text, „Pools im Finder“); Aero hat zusätzlich
  die eigene Karte. Idee: bei PancakeSwap Zahlen aus dem Pool-Finder (Zahl der Farmen, CAKE am Tag, beste APR je
  Range, Link zur besten Farm). Screenshot zum Vergleich: `23-dexe-pancakeswap` des App-Tests.
- Danach testen wie üblich (`npm test`, `tsc`, `test:app` mit neuer Prüfung der Farm-Karte, `test:web`, Build mit
  `-Xlint:all`, Zertifikat), Release 1.33.0 (versionCode 60), README.

**Umgebung:** in dieser Session ergänzt (vom Nutzer bestätigt) api.openchain.xyz, api.4byte.sourcify.dev,
www.fables.fi. Keystore aus dem Upload dieser Session im Scratchpad (in einer neuen Session weg).

### 1.32.0 (released 18.12.2026 nachts, Branch `claude/eager-newton-159yqj`, versionCode 59): Geld des Portfolio-Traders

Auftrag (mit Keystore und drei Fotos eines Portfolio-Traders: 15 Coins, 10 Chains, Budget 20 $, automatisch, Zinsen
erlaubt, Karte „Hält gerade nichts … Freies Geld verzinsen: erlaubt. 20,00 $ liegen gerade im Wallet; der Bot parkt
sie, sobald nichts zu kaufen ist“): „Weiter“, dann „Es wird nirgendwo angezeigt welcher Wert aus den wallet für den bot
geblockt wird. Also 30 usdc auf base oder so was man vorher auswählen muss. Passiert bei dem Bot gerade überhaupt
irgendwas?“

**Zwei Sessions mit derselben Version:** Gebaut als 1.31.0 (versionCode 58, Commit 87401a3). Beim Push lag auf main
schon das 1.31.0 der parallelen Session `claude/festive-ritchie-lr7bct` (CAKE-Farm, ebenfalls versionCode 58). main
zusammengeführt (Quellcode ohne Konflikte, nur CLAUDE.md und Build-Ergebnisse), als **1.32.0** (versionCode 59)
released. Vor einem Release also auch kurz vor dem Bauen `git fetch origin main` prüfen.

**Befund (Antwort an den Nutzer):** Mit 20 $ auf 15 Coins ist ein Anteil etwa 1,33 $, höchstens 2,67 $; Käufe unter
`PORTFOLIO_MIN_TRADE_USD` (10 $) lässt der Bot aus: Er hätte nie gekauft, auch nicht bei steigenden Trends. Parken
erst ab 50 $ (`PORTFOLIO_CASH_MIN_USD`), die Karte sagte trotzdem „parkt sie, sobald nichts zu kaufen ist“. In der
iPhone-Web-App laufen Bots nur, solange die App offen ist.

**Inhalt:**
- **Geld aus** (`PortfolioBot.source` = Chain, Stablecoin, Symbol; Formular `select[aria-label="Geld aus"]`, neue Bots:
  der Stablecoin mit den meisten Dollar auf den gewählten Chains, bestehende behalten ihre Wahl, ohne Quelle
  „Automatisch“ wie bis 1.30.1). In der Auswahl stehen nur Token, die das Orakel als Stablecoin kennt; kennt es auf
  einer Chain keinen (Test-Chain), die nach `isStableSymbol`.
- **Eigenes Geld je Ort:** `PortfolioBook.spots` (Dollar in anderen Stablecoins als der Quelle: Bridge-Ziel,
  Verkaufserlös, aus dem Vault), gebucht von `creditSpot`/`debitSpot`. `workOutReserve` gibt je Bot `BotReserve`
  (`parts`, `wantedUsd`, `missingUsd`): erst `spots`, dann die Quelle, ohne Quelle die größten Stablecoins.
  Mit Quelle zahlen Kauf, Bridge und Parken nur aus dem eigenen Teil (`ownStables`, `ownReserve`); andere Stablecoins
  des Wallets fasst er nicht an. Wechsel der Quelle → Notiz im Verlauf; neues Buch (Modus) löscht `spots`.
- **Anzeige:** Karte Block `.portfolio-wallet` „Im Wallet für den Bot“ (Quelle, `li.portfolio-wallet-part` je
  Stablecoin mit Chain-Logo, Vault, „in Coins“, Warnung `.portfolio-wallet-missing`, „für die anderen Bots gesperrt“),
  Testmodus/aus mit eigenem Satz. `BotRunner.portfolioWallet(id)` und `walletReserved(chainId, token, decimals)` lesen
  den zuletzt gerechneten Stand (`reserveShown`, neu nach 60 s oder nach jeder Transaktion, dann `touch`), Übersicht:
  `.wallet-reserved` unter dem Token („20,00 für Portfolio-Trader“, auch Coins der Bots und Budget des Lern-Traders).
- **Zu kleines Budget:** `portfolioBudgetCheck`/`portfolioBudgetText` (`src/trading/portfolio.ts`, dorthin zog
  `PORTFOLIO_MIN_TRADE_USD`): `never` (größter Anteil < 10 $), `some`, `whole` (Drittel < 10 $), `ok`; Warnung
  `.portfolio-small` auf der Karte und `.portfolio-budget-hint` im Formular (live bei Budget und Coins).
- **Parken:** `PORTFOLIO_CASH_MIN_USD` 10 statt 50 (die Gas-Regel „ein Monat Zinsen ≥ 3 × Gas“ bleibt);
  `PortfolioBook.parkNote` mit dem Grund (Karte: „noch nicht geparkt: … Nächster Versuch …“); mit Quelle nur dort.
- Texte: `BOT_GUIDES.portfolio.safety`, README (Portfolio-Trader: „Geld aus“, „Was im Wallet für ihn liegt“, „Zu kleines
  Budget“; Für Entwickler).

**Tests:** `npm test` 399 (neu: `portfolioBudgetCheck` in `portfolio.test.ts`; `bot-runner.test.ts`: Quelle und
Anzeige, fehlendes Geld, Testmodus hält nichts, mit Quelle kein fremdes Geld, Bridge bleibt eigenes Geld und Kauf von
dort, Parken ab 40 $, 20 $ scheitert an der Gas-Regel mit Grund, unter 10 $), `tsc`, `npm run test:app` ganz grün 174 ✔ (87 Prüfungen, „21725 in 1400 Multicall3-Anfragen, 580 einzeln“; neu: „Geld aus“
im Formular mit USDC auf Base vorgewählt und gespeichert, Warnung bei 20 $ auf 9 Coins, Karte `.portfolio-wallet` im
Testmodus und automatisch mit Vault und Coins, `.wallet-reserved` auf der Übersicht; Screenshots
`38a-portfolio-budget-klein`, `38g-portfolio-wallet`, `8b-wallet-fuer-bots`), `npm run test:web` grün,
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
Zertifikat geprüft. Stolperstein im App-Test: `d.usdc` ist ein Vertrag, die Adresse steht in `usdcAddress`; das Orakel
der Test-Chain kennt den lokalen USDC anfangs nicht als Stablecoin (deshalb die Auswahl nach Symbol). **Nach dem Merge
mit 1.31.0 erneut:** `tsc`, `npm test` 406, `npm run test:app` ganz grün 174 ✔ („21771 in 1408 Multicall3-Anfragen, 588
einzeln“), `npm run test:web` 13 ✔, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0/0, signiert,
Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

**Offen:** Die Farming-Analyse liegt in `notes/farming-analyse.md` (von der parallelen Session, die 1.31.0 mit der
CAKE-Farm released hat; deren Reihenfolge der nächsten Farmen steht unter 1.31.0). Die Bridge-Strecke des Portfolio-Traders und das Parken auf einer echten Chain sind weiter nur in Unit- und App-Test
geprüft.

**Umgebung** (`env_013qUU7gmuiNfVY6Vp3pkHne`, „Trading-bot-“, laut `get_environment` ohne Setup-Skript): Werkzeuge von
Hand nach `/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6, Init-Skripte), `npm ci`,
`android/local.properties`, `e2e/vorbereiten.sh` (zusammen etwa 5 min). **Seit dem Ende dieser Session hat die
Umgebung ein Setup-Skript** (vom Nutzer bestätigt): dieselben Schritte, jeder Werkzeug-Schritt nur, wenn er fehlt,
Fehler brechen den Start nicht ab (Meldung „… fehlgeschlagen“, Logs in `/opt/conan-tools/*.log`). In dieser Session
ganz durchgelaufen (Werkzeuge in einen leeren Ordner, dann mit Checkout); in einer frischen Session noch unbestätigt:
erst `ls /opt/conan-tools` prüfen. Keystore aus dem Upload dieser Session im Scratchpad.

### 1.31.0 (released 18.12.2026 nachts, Branch `claude/festive-ritchie-lr7bct`, versionCode 58): CAKE-Farm

Aufträge nach 1.30.1: „Bist du dir sicher bei den Pools, dass es keine weiteren Farming-Pools wie bei Aero gibt? In
Aero wird die APR für einzelne Intervalle angezeigt. Es gibt doch auch andere Anbieter, die den DEX-Token als Belohnung
ausgeben … Das muss ganz genau analysiert werden“, dann „Cake Farm etc müssen mit eingearbeitet werden“, „Weiter, alle
Farmen aus der Analyse einbauen“ und „Analyse abschließen, nix Ungeprüftes“ (jede Adresse an der Chain, jeder
Selektor gegen den Bytecode, Zahlen mit Quelle und Datum; was nicht prüfbar ist, getrennt mit Grund, nicht als
Empfehlung). Gewünscht ist auch die APR je Range (wie aero.xyz) für alle Farm-Pools im Pool-Finder. In dieser Session
(mit Keystore): „Weiter“, „Baue parallel die DEX Liste ab mit farms die analysiert wurde“, dann **„Erstmal alles sichern
und danach alles der Reihe nach abarbeiten nicht auf einmal“**: keine parallelen Agenten mehr, eins nach dem anderen,
jede Farm mit eigenem Release. Danach „Alles sichern“ und „Übergabe aktualisieren“ (Stand unten).

- **Analyse:** `notes/farming-analyse.md` (Rangliste aus DefiLlama vom 18.12.2026 mit Stand je Kandidat; die übrigen
  Kandidaten sind an der Chain noch nicht fertig geprüft). Skripte in `notes/farming-skripte/`.
- **CAKE-Farm (PancakeSwap MasterChef V3):**
  - `src/masterchef.ts` (Calldata stake = `safeTransferFrom` an den MasterChef, `withdraw(tokenId,to)`, `harvest`,
    `collect`/`increaseLiquidity`/`decreaseLiquidity` über den MasterChef im `multicall`; `MasterChef.connect`, Farm je
    Pool mit 10 min Cache, Raten `getLatestPeriodInfo(pool).cakePerSecond / 1e12` geteilt durch
    `lmPool().lmLiquidity()`, `farmedPositions`), Zweige in rebalancer.ts, engine.ts, trader.ts, ui.ts,
    dex-adapter.ts, dexes.ts (`PANCAKE_MASTERCHEFS`, `DexContracts.masterChef`, `DexInfo.masterChef`).
    MasterChef-Adressen auf BNB Chain, Ethereum, Base, Arbitrum an der Chain geprüft; aktiv nur BNB Chain (54 Pools,
    gut 3.100 CAKE am Tag; die anderen endeten am 15.11.2026, totalAllocPoint 0).
  - Eine gefarmte Position behält ihre Gebühren (anders als Aero), keine Mindest-Stakezeit, ohne veCAKE-Boost
    gerechnet. Die App schreibt überall „CAKE“ (der Token heißt „Cake“).
  - **Pool-Finder:** `scanChefPools` in `src/gauge-pools.ts` (Ziel mit `masterChef`, `chain-pools.ts` `gaugeTargets`,
    `FINDER_NAMES`): `poolLength`/`poolInfo(pid)` ab pid 1, allocPoint > 0, je Pool slot0, Liquidität, Guthaben,
    `getLatestPeriodInfo`, `lmLiquidity`; `GaugeAprs.farm = 'masterchef'` (Gebühren zählen in der Farm voll),
    `enrich` in `pool-sources.ts` nimmt `apyBase`/Gebühren aus DefiLlama bzw. KyberSwap dazu. Live am 18.12.2026: 54
    Farmen, erster Lauf 6 Anfragen, danach 4; USDT/WBNB 0,05 % ±1,5 % 381 %, ±3,5 % 166 %.
  - **Stolperstein EIP-7702:** Die anvil-Testschlüssel haben auf BNB Chain (und anderen Chains) eine Delegation an
    einen Sweeper (`onERC721Received` leitet das NFT weiter). `e2e/pancake-farm-fork.ts` setzt
    `anvil_setCode(wallet, '0x')`. Gilt für jeden Fork-Test, der ein NFT an eine Test-Wallet schickt.
- **Tests:** `tsc`, `npm test` 401 (neu `test/masterchef.test.ts` mit 6 Tests, CAKE-Farmen in
  `test/gauge-pools.test.ts`), `npm run e2e:pancake` (U1–U5), `npm run e2e:pancake-farm-fork` (echter MasterChef:
  Rebalance holt 3,28 CAKE beim Verlassen der Farm, tauscht, legt neu an, wieder in der Farm; CAKE-APR der neuen
  Position 210 %; Compound in der Farm ohne Verlassen), `FORK_DEAL=1 FORK_CHAIN=56 FORK_DEXES=pancake-v3
  E2E_PORT=8558 npm run fork:anlegen` (Trader legt an und bringt in die Farm, Rest ≈ 0,11 USDT). `npm run test:app` ganz grün,
  174 ✔ (87 Prüfungen), „21726 in 1376 Multicall3-Anfragen, 574 einzeln“ (die alte Prüfung „kein CAKE-Farming“ der
  PancakeSwap-Karte ersetzt: Karte nennt „CAKE-Rewards in der Farm“, „Gebühren auch in der Farm“, „Farmen auf BNB
  Chain“, „MasterChef V3“), `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0
  javac-Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld; der
  Schalter „In die Farm“ in der App nur auf dem Fork (Rechner-Bot und Trader), nicht im App-Test (bräuchte eine
  nachgebaute Farm).
- **Parallele Agenten gestoppt:** Für Nest CL, Fables, Algebra-Farmen (KittenSwap, Hydrex, Supernova) und Gauge-Farmen
  (Hybra, Alandale, Alien Base, Arrowfarm) liefen kurz Agenten in Worktrees (`.claude/worktrees/`, gitignored); sie
  hatten nur recherchiert, **kein Code**. Erste Hinweise: Alien Base belohnt wohl ERC-20-LP-Token (ALM/Bunni) statt
  eigener Positionen; der Voter von KittenSwap hat eigene Funktionsnamen.
- **Als Nächstes, der Reihe nach, je Farm einzeln** in der Reihenfolge der Rewards: Fables (Robinhood Chain), Nest CL
  (HyperEVM), KittenSwap, Hybra, Supernova (APR prüfen), Alandale, Hydrex, Alien Base/Arrowfarm (nur wenn eigene
  Positionen Rewards bekommen); jede mit Prüfung an der Chain (Adressen, Selektoren gegen den Bytecode), Fork-Test,
  Pool-Finder mit APR je Range, eigenem Release. Dazu `notes/farming-analyse.md` mit jedem Schritt fortschreiben.
- **Umgebung:** in dieser Session ergänzt www.fables.fi, api.openchain.xyz, www.4byte.directory,
  api.4byte.sourcify.dev. Keystore aus dem Upload dieser Session im Scratchpad (in einer neuen Session weg).

### 1.30.1 (released 18.12.2026 abends, Branch `claude/ecstatic-knuth-3r4wah`, versionCode 57)

Aufträge: „Der Zinsen freies Geld bot ist nicht automatisch implementiert in den Portfolio bot korrekt? Nix das der
eine bot dem anderen das Budget weg ist. Deswegen lieber als Option im Portfolio bot das man zustimmt …“ (Session auf
`claude/sleepy-hypatia-raj8qc`, WIP-Commit 673b18d), in dieser Session „Weitermachen“ (mit Keystore) und „Es muss
natürlich angezeigt werden wie viel mit wie viel apr in stable pools oder vaults eingezahlt wird etc.“. Dazu die Frage,
ob es weitere Farming-DEXe wie Aero gibt (DEX-Token als Reward, APR je Intervall): **eine Analyse lief parallel im
Hintergrund** (nur lesend, Scratchpad); ihr Ergebnis kommt in die nächste Übergabe, nichts davon ist in 1.30.1.

**Gefundene Lücken in 1.30.0:** (1) Vault-Anteile waren nicht je Bot getrennt: Portfolio-Trader (`readCash`/
`unparkCash`) und Zins-Optimierer (Wechsel hebt „alles“ ab) zählten und hoben **alle** Anteile des Wallets am Vault ab,
auch die des anderen Bots oder eigene Einzahlungen des Nutzers. (2) Das freie Geld des Portfolio-Traders war nur vor dem
Zins-Optimierer geschützt, nicht vor Sparplan, Gas-Wächter, Kurs-Order, Lern-Trader.

**Inhalt:**
- **Eigene Anteile:** `vault-trader.ts` `planWithdraw(…, ownShares?)` (alles = nur eigene Anteile, Teilbetrag ≤ Wert der
  eigenen), `withdraw` gibt `burned`. `PortfolioCash.shares`, `ParkedVault.shares`; `bot-runner.ts` `cashShares`
  (Bücher aus 1.30.0: `inUsd` zum Kurs jetzt), `yieldShares` (vorher: Anteile des Wallets minus die der
  Portfolio-Trader im selben Vault), `sharesWorth`/`sharesFor`, `rememberVault(…, added, usd)`.
- **Freies Geld gesperrt:** `spendable` zieht für **alle** Bots `portfolioReserved` ab (`workOutReserve`: freies Geld
  je Portfolio-Trader mit echtem Geld = frei − geparkt, verteilt auf die Stablecoins seiner Chains, größte zuerst;
  Cache `this.reserve`, zurückgesetzt in `runBot`, `confirm`, nach jedem `act`); `stables(chainId, self)`.
- **Zustimmung:** Häkchen „Freies Geld verzinsen“ für neue Bots **aus**; Karte mit „Zinsen erlauben …“ (Dialog: Regeln,
  eigene Anteile, Sperre, Vault mit Name/Protokoll/Chain/TVL/APR jetzt und Zinsen im Monat (`cashChoices`), Rückblick,
  Risiko; echtes Geld mit `authenticate`) bzw. „Zinsen ausschalten“; `BotRunner.setParkCash(id, on)`.
- **Anzeige** (`parkedBox` in `portfolio-ui.ts`, Klassen `.parked-box`, `.portfolio-parked`, `.yield-parked`): Vault,
  Protokoll, Chain, TVL (`runner.finderVault`), **Eingezahlt**, **Wert jetzt**, **APR**, **Zinsen bisher** (2×2),
  ≈ je Tag und Monat; beim Portfolio-Trader zusätzlich, was noch ohne Zinsen im Wallet liegt, ohne Zustimmung der
  mögliche Vault mit APR. Zins-Optimierer: `ParkedVault.inUsd/valueUsd/apy/earnedUsd` (in `stepYield` je Blick
  gepflegt; ein Wechsel trägt die Zinsen des alten Vaults in `earnedUsd` weiter; ältere Zustände ohne `inUsd` zählen
  ihren Wert beim nächsten Einzahlen als eingezahlt). Geparkt wird weiter nur in **Vaults**, nicht in Stable-Pools
  (eine LP-Position bräuchte den Rebalancer und hat Risiko durch Preisbewegung).

**Tests:** `npm test` 394 (neu in `bot-runner.test.ts`: Portfolio-Trader und Zins-Optimierer im selben Vault mit einer
Einzahlung des Nutzers, Buch aus 1.30.0 ohne Anteile, Sparplan und Gas-Wächter lassen das freie Geld liegen,
`setParkCash`, Buch des Zins-Optimierers mit Wechsel und altem Zustand; der Test-Vault rechnet jetzt mit Anteilspreis),
`tsc`, `npm run test:app` ganz grün 174 ✔ (87 Prüfungen, „21701 in 1399 Multicall3-Anfragen, 576 einzeln“; neu:
Häkchen aus, Karte ohne Zinsen nennt Steakhouse USDC mit APR, Dialog „Zinsen auf freies Geld erlauben?“, Papier-Box,
`.portfolio-parked` mit echtem Geld und eigenen Anteilen = gemessene Anteile, `.yield-parked`; Screenshots
`35b-zins-optimierer-vault`, `38c-zinsen-zustimmung`, `38f-portfolio-zinsen`), `npm run test:web` 12 ✔,
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

**Offen:** Ergebnis der Farming-Analyse (siehe oben) einbauen, was sich lohnt. Die Bridge-Strecke des
Portfolio-Traders und das Parken auf einer echten Chain sind weiter nur in Unit- und App-Test geprüft.

**Umgebung:** Setup-Skript lief (`/opt/conan-tools`, `node_modules`, `local.properties`, e2e-Artefakte); Keystore aus
dem Upload dieser Session im Scratchpad.

### 1.30.0 (released 18.12.2026 abends, Branch `claude/sleepy-hypatia-raj8qc`, versionCode 56)

Aufträge: „Den bot so gut wie es geht mit Wissen füttern / Bitte alles weiter optimieren / Kümmere dich zusätzlich um
ein besseres Design der App“, dann (Foto des Formulars „Portfolio-Trader anlegen“) „Warum hat der bot so wenig coins
zur Auswahl? Sollte man das nicht noch ausweiten“ und „Xrp soll dabei sein“.

**Messung** (Simulator `scripts/tmp-portfolio-research.ts` aus f53bc14, erweitert um Funding: `FUNDING=<datei>`,
`FROM2023=1`; Funding stündlich von Hyperliquid `fundingHistory` seit 2023-05 für 16 Coins; Werte Ruhig, Gruppen
Standard 9 / ohne Gold 8 / breit 16, ab 2021-06, Rückgang in Klammern):
- Regel: 72,9 % (28,4) / 77,2 (31,4) / 61,7 (28,6); Normal 70,9 (42,5) / 71,0 (47,0) / 56,8 (42,5).
- **Bitcoin-Marktlage** (Altcoins halber Anteil, solange BTC unter seinem 200-Tage-Schnitt): Ruhig 74,6 (24,5) /
  83,3 (27,2) / 67,6 (24,4); Normal 70,1 (35,0) / 70,1 (38,9) / 66,9 (37,3). Rückgang in allen 6 kleiner, im Fall
  besser, im Anstieg 2023/24 10 bis 15 Punkte schlechter. **Entscheidung:** Anzeige und Werkzeug im Rückblick,
  entscheidet nicht mit.
- **Zinsen 4 % auf freies Geld:** Ruhig 102,2 (25,4) / 110,2 (28,6) / 89,6 (23,9). **Gebaut.**
- **Funding** (ab 2023-06): Anteil halbieren bei 7-Tage-Funding über 30 % im Jahr: Standard Ruhig 67,7 statt 90,5,
  Normal 75,3 statt 112,8, breit Normal 42,4 statt 81,5; ab 50 % kleinere Verluste; mehr kaufen bei negativem Funding
  ≈ gleich. **Nur Anzeige.**
- **Mehr Coins** (App-Rückblick `reviewPortfolio`): Standard 9 Ruhig/Normal ab 2021 76,5/74,4, ab 2023 106,4/124,1,
  ab 2025 11,8/11,6; **mit XRP** 67,0/61,0, 96,2/120,5, 10,3/11,3 (in allen sechs schlechter); mit XRP und SOL
  78,7/88,9, 102,2/123,1, 8,3/8,7; nur XRP −12,6/−44,7 (Halten −26,8). Vorauswahl bleibt bei 9, XRP ist wählbar.

**Inhalt:**
- **Zinsen auf freies Geld** (`PortfolioBot.parkCash`, Schalter „Freies Geld verzinsen“, neue Bots an, alte aus):
  `bot-runner.ts` `parkCash`, `unparkCash`, `readCash`, `paperInterest`, `cashVaults` (Vault des Vault-Finders:
  Gruppe Stable, einzahlbar, TVL ≥ 5 Mio. $, ≥ 14 Tage, ohne Sperrfrist, gleicher Stablecoin; ab 50 $; ein Monat Zinsen
  ≥ 3 × Gas für 1 Mio. Gas, sonst nach 6 h wieder). Geparkt wird nur, wenn nichts zu kaufen ist; vor einem Kauf holt er
  das Nötige heraus, bei Not-Stopp oder Schalter aus alles. Zinsen über `addPortfolioProfit` (`book.interestUsd`),
  noch nicht abgeholte zählen im Wert. Papier: Zinsen mit dem APY des besten Vaults (`book.cash.paper`).
  `PortfolioBook.cash` (`PortfolioCash`), `parkLookAt`. Rückblick mit dem APY (`review.cash`, sonst 4 %); Bots aus 1.29.0
  rechnen ihren Rückblick einmal neu (`!book.review.cash`). Der **Zins-Optimierer** lässt das freie Geld eines
  Portfolio-Traders mit echtem Geld liegen (`yieldSpendable`, je Stablecoin auf dessen Chains; vorher hätte er es
  geparkt).
- **Bitcoin-Marktlage:** `marketRegime`, `book.market` (BTC-Tageskerzen werden immer mitgeladen, Fehler dabei zählen
  nicht), Werkzeug `market` in `PORTFOLIO_TOOLS`, `runRule(…, tool, { btc, cashApy })`, Karte `.portfolio-market`.
- **Funding:** `hyperliquidContextsRequest`/`parseHyperliquidContexts` (`metaAndAssetCtxs`, Rate × 24 × 365),
  `CoinSignal.funding`/`openInterestUsd`, `fundingText` (über 30 % hoch, über 15 % erhöht, ab 5 % normal), Zeile
  „Funding“ in der Analyse je Coin.
- **37 Coins zur Wahl** (vorher 15): XRP (Binance-Peg auf BNB Chain und cbXRP auf Base), SOL, DOGE, ADA, LTC, TRX, DOT,
  NEAR (Binance-Peg auf BNB Chain), ENA, LDO, PENDLE (Arbitrum und Ethereum), CRV, ONDO, ENS, FET, INJ, ETHFI, MORPHO
  (Base und Ethereum), SKY, VIRTUAL (Base), GMX (Arbitrum), WLFI. Geprüft am 18.12.2026: Symbol und Stellen an der
  Chain, Preis der Adresse bei CoinGecko (Binance-Peg und cbXRP), Liquidität bei DexScreener ab 0,4 Mio. $, Tageskerzen
  bei Hyperliquid. **Nicht** aufgenommen: SOL auf Base (`0x3119…cf82`, „Solana“, 1,9 Mio. $; CoinGecko drosselte,
  Herkunft ungeprüft), cbDOGE/cbADA/cbLTC auf Base (zu wenig Liquidität), BCH, FIL, ATOM, EIGEN, ZRO, WLD, APE, RENDER
  (ERC-20 RNDR), Coins mit Faktor bei Hyperliquid (kPEPE, kSHIB, kBONK). Formular: Hinweis
  `.portfolio-coin-missing`, wenn ein gewählter Coin auf keiner gewählten Chain liegt; Text zur Vorauswahl.
- **Design:** Verlauf des Gesamtguthabens auf der Übersicht (`src/app/worth-history.ts`, Speicher `gesamtwertVerlauf`,
  ein Punkt je 30 min, 120 Tage; nur wenn alle Werte gelesen sind; Umschalter 24 h/7 T/30 T/Alles, Linie
  `.worth-line`, gelöscht mit „Wallet entfernen“); Meldungen (Toasts) mit Symbol, gleiche Texte nur einmal, antippen
  schließt, ein- und ausblenden; Ersatz-Logos mit Buchstaben (`logoMark`, `inlineLogo(url, kind, name)`) für DEXe und
  Protokolle ohne Logo oder wenn das Laden scheitert; lange Zahlen im Verlauf der Wallet und der Bridge lesbar
  (`readableAmounts` in `log-text.ts`).
- **Fehler behoben:** Zins-Optimierer mit „Bleibt im Wallet: 0“ scheiterte bei jedem Durchlauf („Der Betrag muss größer
  als 0 sein“, `parseAmount`); „0“ gilt jetzt wie ein leeres Feld.

**Tests:** `npm test` 389 (neu: Marktlage und Zinsen im Rückblick, `marketRegime`; `bot-runner.test.ts`: Parken,
Abheben für einen Kauf, Zinsen, Schalter aus, Papier-Zinsen, Zins-Optimierer lässt das freie Geld liegen (mit „0“);
`readableAmounts`; `worth-history.test.ts`), `tsc`, `npm run test:app` ganz grün 174 ✔ (87 Prüfungen, „21834 in 1425 Multicall3-Anfragen, 647 einzeln“). Neu im App-Test: ETHs
Tageskerzen schwanken im Test ±5 % (so kauft „Ruhig“ nur gut die Hälfte), Tipps wie auf Base (`cheapTips`, sonst
lohnt das Gas das Parken von 143 $ nicht), Portfolio-Trader parkt den Rest in Steakhouse USDC (Screenshot
`38f-portfolio-zinsen`), Marktlage, Papier-Zinsen, Funding in der Analyse, 37 Coins und Hinweis bei SOL ohne BNB
Chain; Übersicht mit Verlauf (`8-uebersicht`). `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert, Zertifikat geprüft. Nicht am Gerät,
nicht mit echtem Geld; die neuen Coins sind nur über Adresse und Liquidität geprüft, kein Kauf auf einem Fork.

**Offen:** Die Bridge-Strecke des Portfolio-Traders und das Parken auf einer echten Chain (nur Unit- und App-Test).
Funding als Entscheidung nur, wenn eine Messung über mehr Jahre trägt (Daten erst ab 2023-05).

**Umgebung** wie unter 1.29.0 (Keystore aus dem Upload dieser Session im Scratchpad). Die Erweiterung des
Simulators um Funding und die Skripte für Funding und Coin-Prüfung lagen nur im Scratchpad; der Simulator selbst liegt
weiter in f53bc14.


### 1.29.0 (released 18.12.2026 abends, Branch `claude/sleepy-hypatia-raj8qc`, versionCode 55)

Aufträge (in der Session davor auf `claude/optimistic-mayer-9eitxy`, WIP-Commit f53bc14): „Weiter mit Verbesserungen.
Insbesondere mit dem automatischen trading bot“ (= Portfolio-Trader), dann „Baue Fibonacci etc bei der Analyse ein“,
dann „Übergabe sofort alles sichern“. In dieser Session (mit Keystore und Fotos der letzten Antwort): „Weiter mit
bereits bearbeiteten Branch“: Der Session-Branch `claude/sleepy-hypatia-raj8qc` beginnt auf f53bc14 und hat alles davon.

**Messung** (Hyperliquid-Tageskerzen, am 18.12.2026 neu geladen, 0,3 % je Tausch, drei Coin-Gruppen: Standard 9,
ohne Gold 8, breit 16 mit SOL/XRP/DOGE/ADA/LTC/ARB/OP; PAXG gibt es bei Hyperliquid erst ab 27.03.2025). Rückblick
der App (`reviewPortfolio`) ab 2021-06 / 2023 / 2025, Werte Ruhig/Normal:
- **Anteile nach Schwankung** (1/Volatilität 60 Tage, höchstens 2× gleicher Anteil, Rest anteilig): Standard ab 2021
  76,5 % (DD 28,4) / 74,4 % (42,5) statt gleich verteilt 73,9 % (30,8) / 72,0 % (47,0); breit 63,4 / 54,0 statt
  55,0 / 46,5; ab 2023 Standard 106,4 / 124,1 statt 100,9 / 127,2; ab 2025 11,8 / 11,6 statt 9,5 / 11,4. Mehr in 17
  von 18 Feldern (gemessen mit `SLOT_CAP = 1`, das ergibt gleiche Anteile). Halten: ab 2021 +16,2 % (DD 79,1), ab 2023
  +195 %, ab 2025 −39,9 %. Stand Dezember 2026 (alle 9 Coins 0/3, Abwärtstrend): Anteile PAXG 22,2 % (Deckel), BTC
  11,1, ETH/BNB 10,8, LINK 10,2, AVAX 9,9, HYPE 9,5, AAVE 8,2, UNI 7,3.
- **Fibonacci, RSI, MACD, ADX, Überkauft als Zusatz:** keins hält über Gruppen, Zeiträume und beide Risiken. Ab 2021
  Ruhig Standard/ohne Gold/breit: Regel 76,5/79,6/63,4 %; Fibonacci-Stimme 80,2/86,1/51,0; RSI>50 79,2/92,9/72,0;
  MACD 66,7/65,9/65,5; ADX<20 halb 66,8/72,8/56,2; Überkauft (RSI>80 halb) 56,6/59,8/43,5. Normal: Regel 74,4/76,1/
  54,0; Fibonacci 63,2/54,4/33,2; RSI 67,1/57,4/53,5. **Entscheidung:** Werkzeuge entscheiden nicht mit; die Karte
  zeigt sie als Analyse, der Rückblick rechnet aus, was jedes gebracht hätte. Eine RSI-Stimme nur für „Ruhig“ wäre eine
  Option, wenn der Nutzer es will (11 von 12 Feldern besser, mit Normal 9 von 12 schlechter).
- **Zinsen auf freies Geld** (Simulator der Session davor, 4 % im Jahr angenommen): größter Gewinn, rein additiv:
  Standard Ruhig +70,5 → +99 %, DD 26,2 %. **Nicht gebaut** (siehe „Als Nächstes“).
- Die Messskripte (`scripts/tmp-*`) sind vor dem Release gelöscht; sie liegen im Commit f53bc14
  (`git show f53bc14:scripts/tmp-portfolio-research.ts`, `tmp-review-check.ts`, `tmp-hl-candles-fetch.mjs`). Aufruf:
  Kerzen laden mit `NODE_USE_ENV_PROXY=1 node scripts/tmp-hl-candles-fetch.mjs BTC ETH …` (schreibt `candles-1d.json`
  ins aktuelle Verzeichnis), dann `npx tsx scripts/tmp-review-check.ts <candles>` (Skripte, die `src/` importieren,
  müssen im Repo liegen).

**Inhalt:**
- `src/trading/analysis.ts` (neu): `analyseCoin(rows)` → Fibonacci-Schwung der 200 Tage (`fibSwing`: Hoch/Tief mit
  Datum, Aufwärts/Abwärts, Tiefe, Stufen 23,6/38,2/50/61,8/78,6 %), Unterstützung/Widerstand (nächste Stufe bzw.
  50/100/200-Tage-Schnitt, Hoch/Tief der 200 Tage), RSI(14), MACD(12,26,9), ADX(14), Bollinger(20,2);
  `analysisLines(a, money, date)` Klartext je Werkzeug; `DailyRow` = `[t, close, high?, low?]`, `highsLows` nimmt den
  Schluss, wo Hoch/Tief fehlen oder unsinnig sind.
- `src/trading/portfolio.ts`: `portfolioSlots` (`SLOT_VOL_DAYS` 60, `SLOT_CAP` 2, Coins ohne Signal halten ihren
  gleichen Anteil frei), `CoinSignal.slot`/`vol60`/`analysis`, `PORTFOLIO_RULE = 2`, `PortfolioTool`/`PORTFOLIO_TOOLS`,
  `Series.trend(i, tool)`, `runRule` (Rückblick mit Drift der Bestände wie im Wallet), `reviewPortfolio(…, tools)` →
  `review.tools`; Band bleibt ¼ des gleichen Anteils; Text „Ziel x % seines Anteils“.
- `bot-runner.ts`: Tageskerzen `[t, c, h, l]` (alte `[t, c]` werden weiter gelesen), `portfolioRuleChanged`
  (`book.rule` ≠ `PORTFOLIO_RULE` → Signale und Rückblick weg, Kerzen und Rückblick neu, Notiz „Neue Regel: …“ nur für
  Bots mit Beständen oder Kurve), Rückblick mit allen Werkzeugen (Protokoll „Zusatz-Werkzeuge im Rückblick …“), Kauf
  nennt den Anteil des Coins. `PortfolioBook.rule` in `src/bots.ts`.
- Karte (`portfolio-ui.ts`): je Coin „Anteil“ (`.portfolio-slot`) und `details.portfolio-analysis` („Analyse ETH“,
  `dl.portfolio-analysis-list`, Zeilen „Fibonacci-Stufen“ und „Kursmarken“ mit Zeilenumbrüchen, `white-space: pre-line`), Kopfzeile „Ruhig · Anteile x bis y %“, Liste `.portfolio-tools-list` „Zusatz-Werkzeuge
  (entscheiden nicht mit)“ mit Punkten gegenüber der Regel, „Ehrlich gesagt“ ergänzt. Texte in `BOT_GUIDES.portfolio`,
  `botExplanation`, Formular (`bots-ui.ts`). README (Portfolio-Trader, Für Entwickler).

**Tests:** `npm test` 382 (neu: `portfolioSlots`, Signale mit Anteil und Analyse, `fibSwing` Auf/Ab, Analyse und
Klartext, Werkzeuge im Rückblick; `bot-runner.test.ts`: Kerzen mit Hoch/Tief, Werkzeuge, Regelwechsel eines alten
Bots), `tsc`, `npm run test:app` ganz grün 174 ✔ (87 Prüfungen; neu: Anteil 100 % bei einem Coin, fünf
Zusatz-Werkzeuge im Rückblick, „Analyse ETH“ aufgeklappt mit Fibonacci-Stufen, Kursmarken, RSI, MACD, ADX, Bollinger;
Screenshots `38d-portfolio-trader`, `38e-portfolio-analyse`; „21557 in 1370 Multicall3-Anfragen, 565 einzeln“),
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen, signiert,
Zertifikat geprüft. Stolperstein im App-Test: Der Reiter Bots klebt Zahl und „%“ mit geschütztem Leerzeichen
(`glueUnits`); Texte vor dem Vergleich mit `.replace(/[\u00a0\u202f]/g, ' ')` angleichen. Nicht am Gerät, nicht
mit echtem Geld.

**Umgebung** (laut `get_environment`: `env_01HpbdDU33BWccBuRtRC5nJt`, „Trading-bot-“, mit api.hyperliquid.xyz,
rpc.hyperliquid.xyz, relay.walletconnect.org u. a.): Das gespeicherte Setup-Skript legt nur die Werkzeuge nach
`/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6, Init-Skripte); `npm ci`,
`android/local.properties` und `e2e/vorbereiten.sh` liefen von Hand (etwa 5 min, siehe „Umgebung einrichten“).

### 1.28.1 (released 18.12.2026 nachmittags, Branch `claude/optimistic-mayer-9eitxy`, versionCode 54)

Auftrag: „Der automatische rebalance hängt sich oft auf / Das muss dringend behoben werden“. Rückfrage beantwortet:
Symptom „lange in Arbeit“ und „Transaktion hängt“, auf allen Chains (Base, Robinhood Chain, HyperEVM). Kein Protokoll
vom Gerät; die Ursachen sind aus dem Code hergeleitet.

- **Ursachen:** (1) Eine Transaktion, die nicht in einen Block kam, blieb mit ihren Gebühren liegen: `sendOnce`
  wartete 3 min, `settlePending` schickte dieselbe Rohtransaktion nur erneut und brach erst nach `STUCK_MS` (15 min)
  mit einer leeren Transaktion ab. Tausche gehen mit 1 wei Priority-Fee raus (MEV-Steuer), Gebühren-Obergrenze
  2 × Grundpreis + Tip. (2) Nach 60 s Warten in `settlePending` endete der Durchlauf; im Hintergrund kommt der
  nächste Wecker im Standby oft erst Minuten später. (3) Die Rohtransaktion ging nur an eine RPC.
- **Lösung:** `Chain.speedUp` (gleiche Nonce und gleicher Inhalt, Gebühren `fasterFees`: +25 %, mindestens Tip der
  Node und 2 × Grundpreis jetzt; neue Version vor dem Senden gespeichert in `PendingTx.replaced`), nach
  `speedUpAfterMs()` 45 s (große Blöcke 150 s), höchstens 4-mal; `checkPending(tx, waitMs)` prüft alle Versionen,
  Status `pending` mit `waitsFor` (frühere Nonce der Wallet offen) → `unblock` ersetzt sie nach 5 min einmal durch
  eine leere Transaktion. `runRebalance` bleibt bei offener Transaktion im Durchlauf, `RUN_BUDGET_MS` 10 min (vorher
  6), `MAX_ROUNDS` 60. Ein beschleunigter Tausch setzt `normalSwapTip`. `sendAndWait` (`tx.ts`: Tausch, Bots, Zap,
  Bridge) beschleunigt ebenso. `PostRpcProvider.relayTransactions` (nur ohne eigene RPC-URL, `publicRpcsOnly`)
  schickt `eth_sendRawTransaction` auch an die anderen RPCs. `Chain.baseFee` nimmt mit großen Blöcken
  `eth_bigBlockGasPrice`, falls höher (live 18.12.2026: kleine Blöcke 0,49 gwei, große 0,1 gwei, Tip 0).
  `Chain.cancel` läuft jetzt unter dem `SendLock`.
- **Tests:** `test/speed-up.test.ts` (6), e2e Szenario **W** (volle Chain: `CrashProvider.minTip` nimmt den Tausch mit
  1 wei an und baut ihn nie ein; Bot sendet nach 3 s mit 1 gwei neu, Rebalance in einem Durchlauf, 7 s). B, C, E
  angepasst: C wartet die Minute bis „nicht ausgeführt“ im selben Durchlauf (vorher zweiter Durchlauf mit
  zurückdatiertem `droppedSince`). `npm run e2e` ganz grün. Endstand (mit der Web-App unten): `npm test` 376, `tsc`,
  `npm run test:web` 12 ✔, `npm run test:app` 174 ✔ (87 Prüfungen), `assembleRelease`/`lintRelease` mit `-Xlint:all
  --rerun-tasks`: 0/0, signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld, nicht in Safari.
- **Beispiel des Nutzers (iPhone-Web-App, Aero auf Base, an der Chain nachgelesen):** Entstaken, Abziehen und Tausch
  in 18 s, dann 27 min keine Transaktion, danach Anlegen, Nachlegen und Staken in 80 s. Keine Transaktion hing: iOS
  hält die Web-App an, sobald sie nicht vorne ist (vermutlich App geöffnet → überfällige Prüfung → Rebalance →
  App verlassen). Auf „Ja alles verbessern“ dafür in 1.28.1 eingebaut:
  - `src/app/web-operation.ts` (`OperationWatch`): Bildschirm an (Wake Lock), solange ein Rebalance/Compound offen ist,
    auch ohne „Bildschirm anlassen“ (nur mit Bot an und App vorne); beim Verlassen der App eine Benachrichtigung
    „Nicht fertig: App öffnen“ (Tag `conan-operation`, nur mit Erlaubnis), weg beim Zurückkehren; Herzschlag alle 5 s
    (`BEAT_MS`), eine Lücke ab 90 s (`FROZEN_MS`) gilt als Pause der Seite → `onFrozen(from, to)`.
  - `main.ts` `syncOperation` meldet offene Abläufe über `platform.setOperation(open, text)` (nur Web; Android hat
    die Methode nicht), `engine.openOperations(note)` schreibt nach einer Pause „Die App lief von … bis … nicht …“
    (`frozenNote`) als Warnung ins Protokoll jeder offenen Position.
  - `ui.ts`: Karte `.operation-notice` auf der Übersicht („… läuft: App bitte offen lassen“) und `.operation-hint`
    an der Position, nur in der Web-App.
  - Tests: `test/web-operation.test.ts` (4), `test:web` (Wake Lock während `setOperation`), `test:app` (Meldungen an
    die Plattform, Pause von 27 min im Protokoll).
- **Offen:** Ein Protokoll eines Hängers vom Handy fehlt weiter. Hängt es noch, zeigt das Protokoll jetzt „mit höherer
  Gebühr neu gesendet“, „wartet auf eine frühere Transaktion deiner Wallet“ oder „läuft schon …, ich mache gleich
  weiter“; danach gezielt weiter.

### 1.28.0 (released 18.12.2026 vormittags, Branch `claude/optimistic-mayer-9eitxy`, versionCode 53)

Auftrag: „Weiter mit Verbesserungen“ (nach 1.27.0). Umgesetzt: der offene Punkt „automatisch große Blöcke
einschalten“, im Bot und im Browser der App.

- **Live geprüft (nur lesen):** `eth_estimateGas` auf rpc.hyperliquid.xyz schätzt auch für eine Adresse auf kleinen
  Blöcken bis 30 Mio. (Schleife 200.000 Runden: 5.295.052; darüber „gas required exceeds: 30000000“). Die App erkennt
  also vor dem Senden, dass ein großer Block nötig ist. Info `userRole` auf HyperCore: „missing“ für unbekannte
  Adressen, sonst „user“/„vault“ usw.
- **`src/hypercore-blocks.ts`** (`HyperBigBlocks implements BigBlockSwitch`): `enable(needed, provider)` (schon große
  Blöcke → nichts; `userRole` „missing“ → `CORE_SEED` 0,1 HYPE an `0x2222…2222`, nur mit 0,05 HYPE Rest, unter dem
  `SendLock`, Meldung `notify`; dann `evmUserModify` true, warten bis `eth_usingBigBlocks` true, 45 s), `release()`
  (nur wenn die App umgeschaltet hat und `pending` = `latest` Nonce; von Hand zurückgeschaltet → nur vergessen).
  `memory` hält „von der App umgeschaltet“ über einen Neustart (Speicher `grosseBloecke:<chain>:<adresse>`).
- **`chain.ts`:** `BlockGasError.bigBlockLimit`/`fitsBigBlock`, Interface `BigBlockSwitch`, `Chain.bigBlocks`;
  `Chain.send` = `sendOnce`, bei `BlockGasError` mit `fitsBigBlock` → `enable` → `sendOnce` → `release` (auch nach
  Revert; bei `PendingError` später). Klappt `enable` nicht, wirft `send` den `BlockGasError` wie bisher (Rebalancer
  `withOrWithoutClaim` geht dann ohne Claim).
- **Engine:** `EngineOptions.coreRequest` (main.ts: `platform.request`), `bigBlockSwitch(chainId)` (eins je Chain mit
  `bigBlockGasLimit`), `createBot` setzt `chain.bigBlocks`, am Ende jedes `cycle()` `release`, `bigBlocksSetByHand`
  (Schalter in der Wallet: die App schaltet dann nicht zurück), `forgetRemoved` löscht den Merker.
- **Browser** (`browser-wallet.ts`): Schätzung über 3 Mio. → Zeile „Große Blöcke: …“ in der Bestätigung, nach
  „Senden“ `enable`, nach der Quittung (`watch`) `release`. **Rechner-Bot** (`src/index.ts`): `HyperBigBlocks` mit
  `fetch`, `release` nach jedem `tick` (Merker nur im Speicher).
- **Tests:** `test/hypercore-blocks.test.ts` (8: hin und zurück mit Gaslimit 5,22 Mio., schon an, Konto fehlt → 0,1
  HYPE, zu wenig HYPE, wartende Transaktion, RPC antwortet nicht, von Hand zurück, Neustart), App-Test: Seite im Browser sendet knapp
  4 Mio. Gas auf HyperEVM (Schleife per `anvil_setCode` an `0x…0b10c5`), das gespielte HyperEVM lehnt mehr als 3 Mio.
  auf kleinen Blöcken ab („exceeds block gas limit“), `evmUserModify` true, dann false; ganz grün, 172 ✔ (86 Prüfungen;
  der HyperCore-Teil liest HyperEVM jetzt mit Tippen auf die Richtung neu, sonst Wettlauf mit anvils Startguthaben).
  `npm test` 366, `tsc`, Build mit `-Xlint:all`: 0 Hinweise, signiert, Zertifikat geprüft. Nicht am Gerät, nicht mit
  echtem Geld; der Bot-Weg (Rebalance) nur in Unit-Tests, nicht an einer echten großen Position.


### 1.27.0 (released 18.12.2026 morgens, Branch `claude/optimistic-mayer-9eitxy`, versionCode 52)

Auftrag: „Core hype muss auch angezeigt werden / Ohne Core Hype konnte ich die Position nicht auflösen / Bitte Hype
auf der Core mit in Bridge und swap einfügen und bei tokenliste in wallet“.

- **Befund an der Chain (nur lesen):** Die Ramses-Position aus 1.26.2 ist aufgelöst und verbrannt, aber über
  ramses.xyz im Browser der App: Auf das HyperCore-Konto kamen HYPE von einer anderen Adresse (HyperCore zog beim
  ersten Eingang eine Aktivierungsgebühr ab, `accountActivationGas`), dann „Enable big blocks“ (L1-Aktion, im Browser der App signiert), dann der
  Multicall der Seite (getReward, decrease, collect, unwrap, sweep, burn) mit 4,1 Mio. Gaslimit, 3,25 Mio. verbraucht,
  in einem großen Block. Die Wallet steht seitdem auf großen Blöcken (`eth_usingBigBlocks` true). **Fehler in 1.26.2:**
  `fitGasLimit` kappte auch mit großen Blöcken bei 3 Mio. (Browser der App, Rebalancer, Trader).
- **Gaslimit:** `ChainInfo.bigBlockGasLimit` (HyperEVM 30 Mio.), `usesBigBlocks(provider, chainId, address)` in
  `chain.ts` (fragt `eth_usingBigBlocks`, 2 min gemerkt, `forgetBigBlocks` nach dem Umschalten); `fitGasLimit(…,
  bigBlocks)` in Chain.send, `tx.ts`, `browser-wallet.ts`. `BlockGasError` nennt den Schalter „Große Blöcke einschalten“.
- **HyperCore** (`src/hypercore.ts`): MessagePack, `actionHash`, `signL1Action` (Domain „Exchange“, Chain-Id 1337,
  Agent `source` „a“), `signUserAction` (HyperliquidSignTransaction, signatureChainId 0xa4b1), `spotSendAction`,
  `orderAction` (IOC), `bigBlocksAction` (evmUserModify), `parseSpotMarket`/`parseSpotBalances`/`parseBook`,
  `planCoreSwap` (Buch ablaufen, Grenze = Slippage hinter der letzten nötigen Stufe, 5 signifikante Stellen und
  höchstens 8 − szDecimals Nachkommastellen, Kauf: Größe so, dass Größe × Grenze ≤ Betrag; Mindestwert 10 $).
  HYPE: Token 150, tokenId `0x0d01dc56dcaaca66ad901c959b4011ec`, 8 Stellen (Größen 2), Paar HYPE/USDC `@107` (Asset
  10107). EVM → Core: HYPE an `0x2222…2222` auf HyperEVM; Core → EVM: `spotSend` an `0x2222…2222`.
- **Oberfläche** (`src/app/hypercore-ui.ts`, `HyperCoreView`): Zeilen `li.wallet-core` in der Token-Liste der Wallet
  (mit Dollarwert im Gesamtguthaben, Teil „HyperCore“ in `.wallet-split`), Karte `section.hypercore-bridge` oben im
  Reiter Bridge (Richtung, Betrag, Max lässt 0,02 HYPE, „HYPE von einer anderen Chain holen“ stellt Relay auf HYPE auf
  HyperEVM: `BridgeView.presetTarget`), Modus „HyperCore“ im Reiter Swap (`SwapMode` `hypercore`, Karte
  `section.hypercore-swap`, „Kurs holen“ → `.core-plan`), Zeile `.core-blocks` mit Schalter `.core-blocks-switch`.
  Verlauf: Chain-Id `1337` = „HyperCore“ (`HYPERCORE_ID` in `chains.ts`, Logo von Hyperliquid), Hash `core-<nonce>`.
- **Geprüft:** Unit-Tests `test/hypercore.test.ts` mit den Vektoren aus `hyperliquid-python-sdk`
  (tests/signing_test.py: Phantom-Agent, L1 dummy/Order mainnet und testnet, usdSend), Fixtures
  `hypercore-spot.json`/`hypercore-book.json` (echt, gekürzt); `chain.test.ts` (große Blöcke). **Live gegen
  api.hyperliquid.xyz/exchange mit einem Wegwerf-Schlüssel ohne Guthaben:** spotSend → „Must deposit before
  performing actions. User: <eigene Adresse>“, Order und evmUserModify → „User or API Wallet <eigene Adresse> does not
  exist.“ (Server stellt genau die Adresse wieder her). Relay kennt HYPE auf Chain 1337, hat aber keine Route
  („NO_SWAP_ROUTES_FOUND“ von Base, HyperEVM und zurück). App-Test: zweite anvil-Chain mit Chain-Id 999
  (`E2E_HYPER_PORT`, Standard PORT+40) unter den echten HyperEVM-RPC-Adressen, `eth_usingBigBlocks` gespielt,
  HyperCore gespielt (`hyperCoreExchange` prüft jede Signatur): 1,5 HYPE hin, 0,5 zurück, Wallet-Zeile, Tausch
  0,5 HYPE → USDC (vorher 0,1 HYPE: „ab 10 $“), große Blöcke an und aus. Nicht am Gerät, nicht mit echtem Geld.
- **Offen:** Andere Token als HYPE zwischen HyperEVM und HyperCore (Systemadresse `0x20…<Index>`, USDC hat einen
  eigenen Weg), Perps-Konto (USDC), automatisch große Blöcke einschalten, wenn ein Rebalance mehr als 3 Mio. braucht.

### 1.26.2 (released 18.12.2026 früh, Branch `claude/optimistic-mayer-9eitxy`, versionCode 51)

Auftrag mit Foto einer Benachrichtigung („Auflösen pausiert: 5 Fehler beim Schritt „Liquidität abziehen“. Letzter
Fehler: could not coalesce error“, Ramses-V3-Position WHYPE/USD₮0 auf HyperEVM) und einem Foto von ramses.xyz („Enable
big blocks … Make sure your Hypercore account has at least 0.1 HYPE“): „Direkt lösen“.

- **Ursache:** HyperEVMs kleine Blöcke (einer je Sekunde) fassen 3.000.000 Gas; die Nodes lehnen jede Transaktion mit
  höherem Gaslimit ab („exceeds block gas limit“), außer der Absender ist über HyperCore (`evmUserModify`, mindestens
  0,1 HYPE auf HyperCore) auf die großen Blöcke (30 Mio., einer je Minute) umgestellt. Das Abziehen einer älteren
  Ramses-Position kostet 2,75 Mio. Gas (decreaseLiquidity; getReward allein 2,32 Mio., alles zusammen 2,93 Mio.), die
  App gab 30 % + 20.000 dazu (3,8 Mio.). ethers meldet die Ablehnung als „could not coalesce error“, `describeError`
  las die Meldung der Node nur aus `info.error`, nicht aus `error` (UNKNOWN_ERROR). Daneben antwortet
  rpc.hyperliquid.xyz etwa jedes 40. Mal auf `eth_getBlockByNumber('latest')` mit „invalid block height: N“.
- **Lösung:** `ChainInfo.txGasLimit` (HyperEVM 3.000.000), `fitGasLimit` in `chain.ts` (Chain.send, `tx.ts`
  sendAndWait, `browser-wallet.ts`): Limit = Schätzung mit Puffer, höchstens die Blockgrenze; Schätzung darüber →
  `BlockGasError` mit Klartext. Rebalancer `withOrWithoutClaim`: Passt der Multicall mit dem Abholen der
  Pharaoh/Ramses-Rewards nicht in einen Block, geht er ohne (Warnung, Rewards bleiben an der alten Position).
  `NODE_TROUBLE` und `isDefiniteRejection`: „invalid block height/number“ ist ein Knotenproblem (neuer Versuch, kein
  Fehler); `Chain.baseFee()` nimmt dann `eth_gasPrice`. `describeError` hängt die Meldung der Node aus `error.message` an.
- **Geprüft:** HyperEVM-Fork mit `anvil --gas-limit 3000000` und genau dieser Position (NFT per Impersonation in ein
  Test-Wallet, Kurs aus dem Bereich geschoben, Rechner-Bot `DEX=ramses-v3`): Abziehen mit Limit 3.000.000, verbraucht
  2.785.352, 84,8 RAM abgeholt und getauscht, neue Position angelegt (Skript nicht im Repo). Gemessen: in etwa jedem
  fünften kleinen Block ist Platz für knapp 3 Mio. Gas. `npm test` 347 (neu: HyperEVM-Antworten in
  `test/chain.test.ts`), `tsc`, App-Test, `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Hinweise, signiert,
  Zertifikat geprüft. Nicht am Gerät.
- **Offen:** Positionen, deren Abziehen allein mehr als 3 Mio. Gas braucht, gehen nur über die großen Blöcke (HyperCore-
  Aktion `evmUserModify` mit `usingBigBlocks: true`, signiert wie Hyperliquids L1-Aktionen; nicht eingebaut). Der
  Browser der App signiert diese Aktion für ramses.xyz bisher nicht („Failed to switch block size“), ob wegen der
  Signatur (EIP-712, chainId 1337) oder fehlender 0,1 HYPE auf HyperCore, ist ungeprüft.


### 1.26.1 (released 18.12.2026 früh, Branch `claude/optimistic-mayer-9eitxy`, versionCode 50)

Auftrag „Weiter“ (App-Test aus 1.26.0 zu Ende bringen).

- **Portfolio-Trader:** Nach Papier-Käufen und -Verkäufen (und nach einer echten Änderung) rechnet `stepPortfolio`
  `equityUsd`/`investedUsd` gleich neu; vorher zeigte die Karte bis zum nächsten Durchlauf (Testmodus bis 30 min)
  „In Coins –“ und den Wert vor dem Kauf. Texte für einen einzelnen Coin („höchstens das ganze Kapital“, „1 Coin,
  1 Kauf oder Verkauf“; vorher „ein ganzes“, „ein 9tel“).
- **Nur für Tests:** `ContractSettings.wrappedGas` (WETH der lokalen Chain). Der Portfolio-Trader nimmt für ETH sonst
  `oracle.gasWethAddress`, auf der Test-Chain (Chain-Id 8453) die echte Base-Adresse ohne Code.
- **App-Test ganz grün:** 160 ✔ (80 Prüfungen), „21353 in 1331 Multicall3-Anfragen, 561 einzeln“. Ursache des
  Abbruchs in 1.26.0: Der Lern-Trader kaufte im CL50-Pool (3.002 $), das Orakel las den tieferen CL100-Pool (3.140 $),
  den der Test allein bewegte. Jetzt gleicht der Test beide Pools vor dem Kauf an (`moveTo(target, tickSpacing)`) und
  bewegt beide zum Stopp. Pool-Finder-Teil: Gruppe „Krypto“ (alle Pools außer dem Stable-Pool), BTC und WETH über die
  Suche. Neu grün: Portfolio-Trader (Rückblick, Papier-Kauf, automatisch WETH für 300 USDC), Not-Aus „12 von 12 Bots
  an“, Tresor, Wallet entfernen, Neues Gerät.
- `npm test` 345, `tsc`, `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, signiert,
  Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.


### 1.26.0 (released 17.12.2026 nachts, Branch `claude/optimistic-mayer-9eitxy`, versionCode 49)

Aufträge (mit Keystore): App-Test 1.25.0 weiter; „Der trading bot muss blockchain übergreifen von alleine arbeiten …
fast nutzlos … Budget freigeben und den Rest macht der bot“; Foto: „In den Pools ist hyperliquid noch nicht drin“;
„Die ganzen etf von hyperliquid etc müssen unbedingt alle erfasst werden“; „Baue parallel am bot weiter“; Foto der
Gruppenleiste: „Btc, eth, xrp als krypto zusammenfassen … Reiter Aktien … nvda, ant etc“, Reihenfolge „krypto,
stables, Aktien, Edelmetalle, Rohstoffe, krypto-Körbe und ETFs“; „App schonmal bauen Sitzung ist bei 90%“.

- **Messung** (Walk-Forward, Tageskerzen von Hyperliquid für 33 Coins, 0,3 % Kosten): Lern-Trader je Coin im Mittel
  −17 %, Median −15 %, 4/33 im Plus, 0/33 erreichten „Trader“. Pool-Auswahl, Momentum-Rotation und adaptive
  Durchschnitte schlechter als eine feste Ensemble-Trendregel (SMA 50/100/200, Gewicht = Anteil × Durchschnitte
  darunter; „Ruhig“ = Vol-Deckel 50 %; Band 25 %). Zahlen in der README (Portfolio-Trader). Skripte nicht im Repo.
- **Portfolio-Trader** (`kind: 'portfolio'`): `src/trading/portfolio.ts` (Coins mit Venues je Chain, `'weth'` = WETH
  der Chain über `oracle.gasWethAddress`; Signale, `portfolioMoves`, `reviewPortfolio`), `bots.ts` (`PortfolioBot`,
  `PortfolioBook` in `state.portfolio`, `portfolioCapital`), `bot-runner.ts` (`stepPortfolio`: Tageskerzen über
  `candlesKey` als `portfolio-1d`, Rückblick beim ersten Mal, Papier im Testmodus, echt je Durchlauf eine Änderung;
  Kauf auf der Chain mit den meisten Stablecoins und Gas, sonst `portfolioBridge` über `hooks.bridge` (Relay, wartet
  20 min); Not-Stopp `maxDrawdownPercent` verkauft alles, `resumeLive`; Bestände in `traderReserved`),
  `portfolio-ui.ts` (Karte), Formular in `bots-ui.ts` (Coin-Chips, Chain-Chips, Budget, Risiko, Not-Stopp).
- **Lern-Trader:** fehlender Kurs ist `BotSkip` mit 30 s (`noPriceYet`), vorher `BotError` mit 5 min Pause (ließ den
  App-Test bei „Kauf mit echtem Geld“ scheitern).
- **Pool-Finder:** HyperEVM als Chain (`displayChain`, `NETWORK_IDS`); Gruppen `crypto | stable | stock | metal |
  commodity | index | etf` (`classify`: Aktien über `listedToken(...).kind === 'stock'`, Krypto = jeder andere Coin
  außer Stablecoins); `FINDER_RULES` 2, alte Listen werden beim Laden mit `reclassify` neu eingeteilt.
- **ETF-Reiter Hyperliquid** (Agent der Session): `src/hyperliquid-funds.ts`, `src/app/hl-funds.ts` (Speicher
  `hlFunds`), Karte `section.hl-card` in `rwa-ui.ts`, `rwa.ts` `EXTRA_CHAINS` (HyperEVM) und `EXTRA_TOKENS` (THBILL).
  Ungeprüft: Spot-Links `app.hyperliquid.xyz/trade/<TOKEN>/<QUOTE>`, HyperEVM-Adressen on-chain (RPC war 403).
- **Tests:** `npm test` 345 (neu `test/portfolio.test.ts`, Portfolio in `bot-runner.test.ts`, `hyperliquid-funds.test.ts`),
  `tsc`, `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, signiert, Zertifikat geprüft.
  **App-Test** (gestartet vor den Gruppen Krypto/Aktien, mitten im Lauf neu gebaut): 73 ✔ bis einschließlich
  „ETF: Märkte auf Hyperliquid“, Bots bis „Kauf mit echtem Geld“ des Lern-Traders (Kurs fehlte kurz, `noPriceYet`
  half), gescheitert an „Verkauf am Stopp“; behoben und ganz grün in 1.26.1 (siehe dort). Nicht am Gerät, nicht mit
  echtem Geld.
- **Umgebung:** `env_013qUU7gmuiNfVY6Vp3pkHne`, ohne Setup-Skript (Werkzeuge von Hand nach `/opt/conan-tools`),
  `api.hyperliquid.xyz` erlaubt, seit 1.26.2 auch rpc.hyperliquid.xyz und rpc.hypurrscan.io.

### Als Nächstes (Reihenfolge)

AAA. **Als Nächstes (Session):** siehe die Übergabe ganz oben und `notes/offene-punkte.md`; die Punkte unten sind nur
   noch die Prüfungen am Gerät je Release bis 1.53.0 (für neuere steht „F. Am Gerät prüfen“ im Abschnitt des Releases).

AAA000000000000000000000. **Nach 1.53.0 (nur der Nutzer):** Bots: Karte eines Bots nach einer Weile ohne Netz
   (Flugmodus) zeigt „Keine Verbindung (seit …)“, der Bot bleibt an und meldet „Verbindung wieder da“. Zins-Optimierer
   mit mehr Geld als „Höchstens je Aktion“ wechselt zum besseren Vault (nach einem Tag). Solana-Wallet mit
   Meteora-Positionen: „Positionen der Wallet suchen“ findet sie (bei vielen Transaktionen über mehrere Starts).

AAA00000000000000000000. **Nach 1.52.0 (nur der Nutzer):** Sparplan bearbeiten: Karte „Nächste Abbuchung“ mit Datum
   und Uhrzeit, „Nächster Kauf → Zu einem Termin …“ auf eine Minute in der Zukunft stellen und prüfen, dass er dann
   kauft; Erinnerung kommt zur gewählten Zeit vorher; mit zu wenig USDC kommt die Warnung bis zu einen Tag vorher (auch
   auf der Übersicht). Portfolio-Trader: Notiz „Neue Regel …“ im Verlauf, Rückblick neu gerechnet.

AAA0000000000000000000. **Nach 1.51.0 (nur der Nutzer):** Perps-Trader mit echtem Geld: Stop steht auf
   app.hyperliquid.xyz gleich nach der Order; „Alle Positionen schließen“ auf der Karte schließt alles (danach „Echtes
   Geld wieder erlauben“). Optionen → Bot: Zeile Akku-Optimierung liest sich richtig.

AAA000000000000000000. **Nach 1.50.0 (nur der Nutzer):** Reiter Bots → Portfolio-Trader anlegen, „Handelt auf“ =
   „Hyperliquid Perps“, erst im Testmodus (Karte mit Positionen, Stop, Rückblick mit Vergleich zu DEXen). Für echtes
   Geld vorher USDC ins Perps-Konto (Reiter Swap → Bridge, HyperCore-Karte), dann klein (z. B. 50 $, 1×) automatisch;
   auf app.hyperliquid.xyz prüfen: Position und Stop-Market (reduce-only) wie auf der Karte.

AAA00000000000000000. **Nach 1.49.0 (nur der Nutzer):** Pool-Finder, Chain „Solana“: Karten von Meteora, Orca und
   Raydium zeigen nach ein paar Sekunden „APR je Range“ (Meteora mit der Zeile „Bins“). Fehlt sie an einer Karte: Foto
   mit Paar und Gebühr (vermutlich ohne Liquidität am Preis oder ein Paar, das die App nicht findet).

AAA0000000000000000. **Nach 1.48.0 (nur der Nutzer):** Reiter DEXe → Meteora; Pool-Finder, Chain „Solana“, Protokoll
   Meteora → „Im Bot anlegen“ mit einem kleinen Betrag (Bin-Array kostet ggf. 0,026 SOL), oder eine Position von
   app.meteora.ag über ihre Adresse hinzufügen: Wert, Range und offene Gebühren wie auf app.meteora.ag. Rebalance
   beobachten (die Position bekommt eine neue Adresse).

AAA000000000000000. **Nach 1.47.0 (nur der Nutzer):** Solana-Wallet mit einem xStock (z. B. SPYx): Menge in der App wie
   in Phantom bzw. auf jup.ag (etwa 1 % mehr als die Rohmenge, Faktor laut Token), Dollarwert wie bei Jupiter. Eine
   Orca/Raydium-Position mit einem xStock: Preis, Range und Mengen wie auf orca.so bzw. raydium.io.

AAA00000000000000. **Nach 1.46.0 (nur der Nutzer):** iPhone-Web-App aktualisieren, Reiter Positionen → „Positionen der
   Wallet suchen“: Fables-Positionen der Wallet erscheinen (die erste Suche dauert bis etwa eine Minute, danach
   Sekunden). In der Android-App findet die Suche sie wie bisher, jetzt auch ohne fables.fi. Fehlt eine: Foto mit
   Version und der Meldung der Suche.

AAA0000000000000. **Nach 1.45.0 (nur der Nutzer):** App aktualisieren und durchsehen: jeder Reiter mit eigener Farbe,
   farbige Schnellknöpfe, getönte Karten. Falls etwas schlecht lesbar ist oder ruckelt: Foto mit Version.

AAA000000000000. **Nach 1.44.0 (nur der Nutzer):** Pool-Finder, Protokoll Supernova (bzw. Blackhole, Thena,
   KittenSwap, Hybra, Pharaoh, Ramses): deutlich mehr Pools mit „Quelle: Chain“ und „APR je Range“; Reiter DEXe →
   Supernova: Karte „NOVA-Farmen“ mit Zahl, Rewards am Tag und den besten Pools.

AAA00000000000. **Nach 1.43.0 (nur der Nutzer):** Reiter Swap → Bridge: in der HyperCore-Karte „Token“ wählen (z. B.
   USDC oder USDT0), eine kleine Menge nach HyperCore und zurück; die Karte „USDC zwischen Spot und Perps“ mit einem
   kleinen Betrag. In der Wallet erscheint das Perps-Konto als „USDC · HyperCore Perps“. Falls USDC nach HyperCore nicht
   ankommt: Foto der Bridge-Karte und des Verlaufs.

AAA0000000000. **Nach 1.42.0 (nur der Nutzer):** Bei einem Rebalance oder Tausch einer Uniswap-V4- oder Fables-Position
   steht im Protokoll keine Zeile „… über Permit2 für den Router/Position-Manager freigeben“ mehr (die Freigabe ist
   eine Signatur in der Transaktion), nur noch „… für den Permit2-Vertrag freigeben“. Falls ein Schritt jetzt mit
   „ExecutionFailed“ scheitert: Foto des Protokolls (die Wallet hätte dann Code, siehe 1.42.0).

AAA000000000. **Nach 1.41.0 (nur der Nutzer):** Pool-Finder, Chain „Robinhood Chain“, Protokoll Fables: Pools mit ETH
   (z. B. ETH/USDG) haben „Im Bot anlegen“; eine kleine Position aus USDG oder WETH anlegen (die App wandelt WETH für
   die Einzahlung um und den Rest zurück), Rebalance/Compound beobachten (Protokoll „… in ETH umwandeln (für die
   Einzahlung)“, „… aus ETH zurück in WETH umgewandelt“). Das ETH für Gas bleibt unberührt.

AAA00000000. **Nach 1.40.0 (nur der Nutzer):** Reiter DEXe → Alandale; Pool-Finder, Chain „Robinhood Chain“, Protokoll
   Alandale; in der Android-App eine kleine Position (z. B. WETH/USDG) anlegen, auf der Karte die LUTE der Wallet
   ansehen, Rebalance/Compound beobachten (LUTE im Protokoll). In der Web-App holt der Bot keine LUTE ab. Gas in ETH.

AAA0000000. **Nach 1.39.0 (nur der Nutzer):** Reiter DEXe → Supernova; Pool-Finder, Chain „Ethereum“, Protokoll
   Supernova („APR je Range“ statt DefiLlamas Riesenwert); eine kleine Position WETH/USDT mit „In die Farm“ anlegen,
   Rebalance/Compound beobachten (NOVA im Protokoll, ggf. „über KyberSwap“). Gas in ETH (wenige Cent).

AAA000000. **Nach 1.38.0 (nur der Nutzer):** Reiter DEXe → Hybra; Pool-Finder, Chain „HyperEVM“,
   Protokoll Hybra („APR je Range“, HYBR zu 80 %); eine kleine Position WHYPE/USDC anlegen und staken, Rebalance/Compound
   beobachten (HYBR im Protokoll). Gas in HYPE.

AAA00000. **Nach 1.37.0 (nur der Nutzer):** Reiter DEXe → KittenSwap; Pool-Finder, Chain „HyperEVM“, Protokoll
   KittenSwap („APR je Range“); eine kleine Position WHYPE/USDC mit „In die Farm“ anlegen, Rebalance/Compound beobachten
   (KITTEN im Protokoll). Gas in HYPE.

AAA0000. **Nach 1.36.1 (nur der Nutzer):** Web-App aktualisieren, in ein Feld tippen, Tastatur schließen, dann
   scrollen: Leiste unten, oben kein Text hinter der Uhr. Falls nicht: Foto mit Version.

AAA000. **Nach 1.36.0 (nur der Nutzer):** Reiter DEXe → Nest; Pool-Finder, Chain „HyperEVM“, Protokoll Nest CL
   („APR je Range“); eine kleine Nest-Position (z. B. WHYPE/USDC) anlegen, auf der Karte die NEST der Wallet ansehen,
   Rebalance/Compound beobachten (NEST im Protokoll). Gas in HYPE.

AAA00. **Nach 1.35.0 (nur der Nutzer):** Web-App aktualisieren (Update-Karte bzw. Optionen → „Nach Updates suchen“),
   in ein Feld tippen (z. B. „Erhöhen“), Tastatur schließen: Die Reiter-Leiste muss unten bleiben. Falls nicht: Foto.
   Pool-Finder: „APR je Range“ an Uniswap-/PancakeSwap-Karten; Reiter DEXe: farbige Logos.

AAA1. **(In 1.35.0 für DEXe, Chains und Reward-Token erledigt; Token-Logos ungeklärt.) Meldung des Nutzers nach
   1.34.0: „Die Logos sind immer noch grau“.** Grau ist der Ersatz des
   Logo-Dienstes (`Logos.java` bzw. Service Worker der Web-App), wenn das Laden scheitert. Betroffen sind die DEXe ohne
   eingebautes Logo, die `dexLogoUrl` (`src/app/logos.ts`) über `protocolLogoUrl` aus dem Netz holt: up. (`up`), Ramses
   (`ramses-cl-v2`), Fluxion (`fluxion-network`), Project X (`project-x`), HyperSwap (`hyperswap-v3`), Fables
   (`fables`), Orca, Raydium; im App-Test (Screenshot `23d-dexe-fables`) ebenso, dort antwortet der Test aber immer grau.
   Vorgehen: auf dem Gerät klären, ob nur diese oder auch Token-Logos grau sind (Foto); prüfen, ob die URLs von
   icons.llamao.fi für diese Slugs antworten (Slug falsch, Umleitung, Format); am besten alle mit
   `scripts/dex-logos.mjs` in `src/app/dex-logo-data.ts` einbauen (braucht icons.llamao.fi in der Umgebung, bisher nicht
   erlaubt) und im App-Test prüfen, dass die Kacheln im Reiter DEXe `data:`-Logos haben.

AAA0. **Nach 1.34.0 (nur der Nutzer):** Reiter DEXe → Fables; Pool-Finder, Chain „Robinhood Chain“, Protokoll Fables
   („APR je Range“); eine kleine Fables-Position mit zwei Token (z. B. USDG/GLD) anlegen und staken, Rebalance und
   FABLES im Protokoll beobachten (Android; in der Web-App ohne FABLES-Abholung).

AAB. **Nach 1.33.0 (nur der Nutzer):** Pool-Finder, Chain „BNB Chain“, Protokoll PancakeSwap: Pille „0,05 %“,
   Volumen, Gebühren/Tag, „APR je Range“ mit „Zusammen“; Reiter DEXe → PancakeSwap: Karte „CAKE-Farmen“; an einer
   gefarmten Position „APR live“ = CAKE + Gebühren, die Gebühren-APR ab der zweiten Prüfung.

AA. **Nach 1.32.0 (nur der Nutzer):** Portfolio-Trader „Bearbeiten“ → „Geld aus“ wählen (z. B. USDC auf Base), Budget
   passend zu den Coins (die Warnung nennt die Grenze: ab 10 $ je Coin ganze Anteile, ab 30 $ je Coin wie gemessen);
   Karte „Im Wallet für den Bot“ und Zeile „… für Portfolio-Trader“ in der Wallet ansehen; Grund, warum nicht geparkt
   wird, auf der Karte.

A0. **Nach 1.31.0 (nur der Nutzer):** Reiter DEXe → PancakeSwap V3 (Karte nennt die CAKE-Farm); Pool-Finder, Chain
   „BNB Chain“, Protokoll PancakeSwap: Farmen mit „APR je Range“ („In der Farm (CAKE)“); eine kleine Position auf BNB
   Chain mit „In die Farm“ anlegen, Rebalance/Compound beobachten (CAKE im Protokoll). Danach die nächste Farm
   (Fables), siehe oben.

A. **Nach 1.30.1 (nur der Nutzer):** Portfolio-Trader: Zinsen nur nach „Zinsen erlauben …“ (Häkchen im Formular für
   neue Bots aus), Karte mit Vault, Eingezahlt, Wert jetzt, APR, Zinsen bisher; Zins-Optimierer-Karte ebenso; Bots
   teilen sich einen Vault, ohne einander Anteile wegzunehmen. Aus 1.30.0: „Marktlage“, Analyse mit „Funding“,
   Übersicht mit dem Verlauf des Gesamtguthabens, Formular mit 37 Coins (XRP dabei, nicht vorgewählt).
   Danach: Ergebnis der Farming-Analyse (weitere DEXe mit eigenem Reward-Token, APR je Range).

B. **Nach 1.29.0 (nur der Nutzer):** Karte des Portfolio-Traders: „Neue Regel …“ im Verlauf, Anteile je Coin, „Analyse
   BTC“ aufklappen, Rückblick mit „Zusatz-Werkzeuge (entscheiden nicht mit)“. Bei Wunsch: RSI-Stimme nur für „Ruhig“
   (siehe Messung).

00000. **Nach 1.28.1 (nur der Nutzer):** Beobachten, ob der automatische Rebalance noch hängt; wenn ja, ein Foto des
   Protokolls (Reiter Verlauf) der Stelle schicken lassen (siehe 1.28.1 „Offen“). In der iPhone-Web-App: Benachrichtigungen
   erlauben (sonst keine Erinnerung „Nicht fertig: App öffnen“), Bildschirm bleibt während eines Rebalance an.

0000. **Nach 1.27.0/1.28.0 (nur der Nutzer):** In der Wallet HYPE auf HyperCore sehen; im Reiter Bridge die Karte
   „HYPE zwischen HyperEVM und HyperCore“; die Wallet steht seit dem Auflösen auf großen Blöcken (jede Transaktion
   auf HyperEVM wartet bis zu einer Minute): in der Wallet „Große Blöcke ausschalten“, ab 1.28.0 schaltet die App
   für zu große Transaktionen selbst um.

000. **Nach 1.26.1 (nur der Nutzer):** Portfolio-Trader am Handy im Testmodus anlegen (Rückblick, Papier-Käufe), dann
   mit kleinem Budget automatisch; die Bridge-Strecke (Relay) ist nur in Unit-Tests geprüft, der Kauf mit echtem Geld
   im App-Test nur auf der lokalen Chain.

00. **Am iPhone prüfen (nur der Nutzer), aus 1.25.0:** WalletConnect: auf aero.xyz bzw. jup.ag in Safari
   „WalletConnect“ → „Copy link“ → App: Optionen → „Mit Seiten verbinden“ → „Link einfügen“ → Verbinden; eine
   Signatur bzw. kleine Transaktion bestätigen (App nach dem Klick auf der Seite nach vorne holen). Positionssuche bei
   jedem Start (Aero-Position der Wallet erscheint im Modus „Nur beobachten“). Lern-Trader im Testmodus anlegen.
0. **Am iPhone prüfen (nur der Nutzer):** Web-App 1.23.0 (Optionen → „Nach Updates suchen“, falls die Update-Karte
   nicht von selbst kommt; danach sucht sie selbst), Aero-Position der Wallet erscheint im Modus „Nur beobachten“;
   Pool-Finder → Chain „Solana“ → „Im Bot anlegen“; Chain „X Layer“ (WQQQX/USDC) mit kleinem Betrag (Gas in OKB).
   Fork-Test für X Layer und Ink steht aus (`FORK_CHAIN=196 npm run fork:anlegen`, braucht ggf. Anpassung).
1. **Am Handy prüfen (nur der Nutzer):** Solana-Positionen aus 1.22.0 mit kleinem Betrag: eine Orca- und eine
   Raydium-Position anlegen (ETF-Reiter → „Pools auf Solana“), „Automatisch“, Erhöhen, Verringern, Auflösen; dazu die
   offenen Punkte aus 1.21.0 (unten) und davor.
2. **Solana weiter:** Meteora (DLMM, Bins); Tausch der Rewards in die Token des Paars; xStocks sind Token-2022 mit
   „Scaled UI Amount“ (Multiplikator ≈ 1, von der App bisher nicht berücksichtigt: angezeigte Mengen können minimal
   abweichen).
3. Metric, Design, weitere DEXe, iOS: wie unter „1.21.0 → Als Nächstes“ (Punkte 3–6 der alten Liste unten).

### 1.25.0 (released 17.12.2026 nachts, Branch `claude/intelligent-davinci-87wtw0`)

Aufträge (mit Keystore): „App Test mit dem trader bot und dann aktualisieren“, dann „Es müssen bei jedem Start ALLE
Pools gefunden werden die die wallet besitzt / Ich kann wenn ich in DEXes einen Anbieter auswählen mich mit der wallet
nicht einloggen … Die Fragen nach Meta mask oder phantom und bei wallet Connect geht auch nix / Bei Solana das selbe“,
präzisiert: gemeint ist die **iPhone-Web-App** („In android ist das drin“). Dann „parallel den bot weiterbauen“,
Projekt-ID von Reown vom Nutzer: `a071f5de62f61fe2741f35b21a12965d` (als `APP_PROJECT_ID` in
`src/app/walletconnect-ui.ts`; eine Projekt-ID ist kein Geheimnis, DEX-Seiten liefern ihre offen aus).

**WalletConnect (neu, `src/walletconnect/`, ohne das SDK):**
- `crypto.ts`: Link `wc:` (auch Deep-Links mit `uri=`), X25519, HKDF-SHA256, ChaCha20-Poly1305, Umschläge Typ 0/1,
  Relay-JWT (EdDSA, did:key). Testvektoren aus den offiziellen Paketen (`test/walletconnect-crypto.test.ts`).
- `client.ts` (`WalletConnect`): Relay `wss://relay.walletconnect.org` (irn_subscribe/batchSubscribe/publish,
  irn_subscription quittiert), Pairing, `approve` (Antwort Tag 1101 auf dem Pairing-Thema, dann wc_sessionSettle
  1102), Anfragen (wc_sessionRequest), Ping, Event, Delete; Zustand im Speicher `walletconnect` (Seed, Pairings,
  Sessions, Vorschläge, offene Anfragen, `handled` = beantwortete Ids gegen doppelte Zustellung). Session 7 Tage.
  `approvedNamespaces`: Schnittmenge mit den Chains der App, Solana Mainnet (auch alte Kennung `4sGj…`).
- Stolpersteine: Die neuen offiziellen Clients (sign-client 2.26) schicken Vorschlag und Zusage über eigene
  Relay-Methoden `wc_proposeSession`/`wc_approveSession` und abonnieren das Thema dabei **nicht** selbst (der Relay
  tut es). `approval()` des offiziellen Clients verliert eine Antwort, die vor dem Aufruf kommt (im Test sofort
  aufrufen). Playwrights `routeWebSocket` gilt nur für Seiten, die danach geladen werden.
- `src/app/walletconnect-ui.ts` (`WalletConnectView`): Karte „Mit Seiten verbinden“ in Optionen (auf dem iPhone auch
  unter jeder DEX-Karte), „Link einfügen“ (Zwischenablage), Vorschlag mit Name/Adresse laut Seite (unbekannte Seite
  gelb), Anfragen über eine zweite `BrowserWallet` mit `anyPage` bzw. `SolanaDappWallet` und einem Dialog der App
  (`confirm` → `authenticate`). Fehlercodes: 4001 → 5000 „User rejected.“, 4200 → 5101, Chain → 5100. Solana:
  signMessage (base58 ↔ base64), signTransaction (Antwort `signature` + `transaction`), signAllTransactions,
  signAndSendTransaction, getAccounts. Verbindung zum Relay nur, solange die App vorne ist (`wake`/`sleep` über
  `onVisible`, `pausedByHost`, `showDashboard`); „Wallet entfernen“ trennt alle Sessions.
- CSP: PWA und Android-Seite erlauben jetzt `wss://relay.walletconnect.org wss://relay.walletconnect.com`.

**Positionen bei jedem Start:** `ui.ts` `autoFindPositions(minAgeMs)` (Merker `positionSearch:<adresse>` =
`at:<zeit>`, wieder nach 2 min, beim Zurückkehren nach 30 min), Engine merkt von Hand entfernte Positionen
(`entfernt:<adresse>`, `removedByHand`, gelöscht mit der Wallet), die Suche lässt sie aus. Solana ebenso
(`SolanaPositions` `solanaRemoved`, Suche über `SolanaWallet.tokenAccounts()`: RPC, sonst Jupiters
`/ultra/v1/holdings`; in der Web-App ungeprüft mit einer echten Solana-Position).

**Lern-Trader** (aus dem WIP 94b78fe der Session davor, Branch `claude/nifty-lamport-03lrkb`, ganz enthalten):
`src/trading/` (Kerzen von Hyperliquid/GeckoTerminal, 344 Varianten, Backtest, Lernen, Level Rookie → Glory),
`bot-runner.ts` `stepTrader`/`traderTrade`, Karte `trader-ui.ts`. Neu in dieser Session: `resumeLive` und Knopf
„Echtes Geld wieder erlauben“ nach dem Not-Stopp (vorher nur Bearbeiten → Speichern), README-Abschnitt.
**HyperEVM** (Chain 999, aus demselben WIP): Project X, HyperSwap V3 (eigener Quoter per State-Override), Ramses V3
mit QuoterV2 und RAM-Rewards an der Position; „Position anlegen“ nennt jetzt PHAR/RAM-Rewards (`stakeLine`).

**Tests:** `npm test` (329), `tsc`, `npm run e2e:walletconnect` (12 ✔, Relay im Speicher) und **live gegen den
echten Relay** (`WC_LIVE=1 NODE_USE_ENV_PROXY=1 npm run e2e:walletconnect`, 12 ✔, mit der Projekt-ID),
`FORK_CHAIN=999 FORK_DEAL=1 npm run fork:anlegen` (Project X, HyperSwap, Ramses je 300 USDC, Rest ≤ 0,02; Tausch USDC →
UBTC), `npm run test:app` (neu: WalletConnect mit dem offiziellen Client als Seite: Verbinden, personal_sign,
Ablehnen, Freigabe als Transaktion gemined, Solana-Nachricht, App im Hintergrund, Trennen; Lern-Trader mit echtem
Geld: Level Trader eingespielt, Kauf WETH mit 25 % von 750 $, Stopp nach 1 % Rückgang, Verlust im Kapital und im
Buch), `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0/0, signiert, Zertifikat geprüft. Nicht am
Gerät, nicht mit echtem Geld.

**Umgebung** (`env_01HpbdDU33BWccBuRtRC5nJt`): in dieser Session ergänzt rpc.hyperliquid.xyz, rpc.hypurrscan.io,
api.hyperliquid.xyz, relay.walletconnect.org. Setup-Skript lief (`/opt/conan-tools`).

### 1.24.2 (released 17.12.2026 abends, Branch `claude/hopeful-meitner-6yexf5`) und was danach offen ist

Aufträge: „Die iOS App funktioniert noch nicht so gut / Verbinden mit wallet auf pcs und Solana funktioniert nur
bedingt / Das muss alles optimiert werden / Sind wirklich alle Edelmetalle und etf erfasst …“, dann „Was ist mit Hype?
… Finde Hype dexes und binde die ein“, dann zwei Fotos vom iPhone/iPad: „Schon geöffnet“ bleibt stehen, und auf einem
älteren iPad (nur Touch ID) scheitert „Face ID einrichten“ („keinen Schlüssel heraus (PRF)“). „Beides beheben aber
erstmal alles sichern“.

**Solana-Wallet im Browser der App (in 1.24.2 released, für Android):**
- Befund PancakeSwap (Playwright mit inpage.js gegen pancake.xyz): Die EVM-Seite verbindet sich mit der App-Wallet,
  der Dialog „Connect“ steht aber fest auf „Solana only“ und listet nur feste Solana-Wallets (Phantom, Binance,
  Solflare, Backpack …); „Conan Money“ erscheint dort nicht, auch nicht mit Wallet Standard.
- Neu `src/app/solana-dapp-wallet.ts` (`SolanaDappWallet`: connect, signTransaction, signAndSendTransaction,
  signMessage; Simulation über alle beschreibbaren Konten, `dappEffects` zeigt SOL- und Token-Änderungen, lehnt
  Übergabe der Wallet/eines Token-Kontos ab, warnt bei Delegate/Close-Authority und unbekannten Programmen;
  Nachrichten, die eine Transaktion sind, werden abgelehnt). `SolanaWallet.signOwn`, `signMessage`,
  `writableAccounts`. `BrowserWallet` leitet `solana_…` an `hooks.solana` weiter (main.ts, `ui.solanaWallet()`).
- `src/inpage/provider.ts` meldet „Conan Money“ zusätzlich nach dem Wallet Standard an (`wallet-standard:register-wallet`
  und `app-ready`, Features standard:connect/disconnect/events, solana:signTransaction/signAndSendTransaction/
  signMessage).
- Wallet-Seiten (TS `isWalletOrigin` und `BrowserPane.java`): www.orca.so, orca.so, raydium.io, jup.ag, www.jup.ag;
  Menü des Browsers mit Orca, Raydium, Jupiter.
- Live geprüft: **jup.ag listet „Conan Money“ unter „Installed“ und verbindet sich** („Wallet Connected“). Orca und
  Raydium zeigen vorher eine Zustimmung zu ihren Bedingungen (im Test nicht stellvertretend bestätigt).
- Offen: Unit-Tests für `solana-dapp-wallet.ts`, App-Test, Signieren live (nur mit leerer Test-Wallet), Texte der
  DEX-Karten von Orca/Raydium („öffnet sich ohne die Wallet“ stimmt auf Android nicht mehr; `openPage` statt
  `openUrl`), README.

**Stand HYPE (HyperEVM, Chain 999), nur recherchiert:**
- DefiLlama „Hyperliquid L1“: Project X 32,6 Mio. $ (Uniswap-V3-Kopie, NPM `0xeaD19AE861c29bBb2101E834922B2FEee69B9091`
  „PRJX V3 Positions NFT“, Factory `0xFf7B3e8C00e57ea31477c32A5B52a58Eea47b072`), Nest CL 18 Mio. $ (nicht für den Bot,
  siehe 1.24.0), HyperSwap V3 7 Mio. $ (Uniswap-V3-Kopie, NPM `0x6eDA206207c09e5428F281761DdC0D300851fBC8`, Factory
  `0xB1c0fa0B789320044A6F623cFe5eBda9562602E3`), KittenSwap 1,8 Mio. $ (Algebra Integral, Factory
  `0x5f95E92c338e6453111Fc55ee66D4AafccE661A7`), Ramses 1,7 Mio. $ (Ramses-V3-Code wie Pharaoh, Rewards RAM
  `0x555570a286F15EbDFE42B66eDE2f724Aa1AB5555`), Hybra 0,4 Mio. $ (Slipstream-artig, Pools als Minimal-Proxy,
  `slot0` mit 6 Feldern).
- Ramses-Doku (www.ramses.xyz/docs/contract-addresses), Block mit Factory `0x07E60782535752be279929e2DFfDd136Db2e6b45`:
  PoolDeployer `0x301d2E3c7Db5904b3971cf9C36195e37c5a14873`, GaugeFactory `0xE17988013E15d29B655634Da0056ba27BA4D3E27`,
  PositionManager `0xB3F77C5134D643483253D22E0Ca24627aE42ED51`, QuoterV2 `0x403Bf94fe505cA0F0b1563C350B57dCeC8303ECd`,
  SwapRouter `0x76D91074B46fF76E04FE59a90526a40009943fd2`, UniversalRouter `0xc43b33b5DF826A48DAE764817647824ED4f476a7`.
  Achtung: Die Seite ordnet je Chain „Legacy, CL, Access, Governance“; welcher RAM/Voter zu HyperEVM gehört, an der
  Chain prüfen (DefiLlama nennt RAM `0x5555…5555`).
- Router und Quoter von Project X und HyperSwap noch nicht gefunden (Swaps laufen fast nur über Aggregatoren
  `0x8549…04ea`, `0x278d…D8F2`, `0x9e9e…d331`); Dokus docs.hyperswap.exchange, app.hyperswap.exchange, prjx.com
  (antwortete nicht). Ausweg: eigener Quoter per State-Override (`src/swap-quoter.ts`), wenn der RPC das kann.
- RPC: rpc.hyperliquid.xyz/evm (`eth_getLogs` bis 1000 Blöcke), hyperliquid.drpc.org (nur 100 Blöcke frei). WHYPE
  `0x5555555555555555555555555555555555555555`, USDC `0xb88339CB7199b77E23DB6E890353E22632Ba630f`, USD₮0
  `0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb`, UBTC `0x9fdbda0a5e284c32744d2f17ee5c74b284993463`.

**Gemeldete Fehler der Web-App: behoben in 1.24.2** (versionCode 47):
- „Schon geöffnet“ blieb stehen (Web Lock `conan-money-app` mit `ifAvailable`, ein angehaltenes oder altes Fenster
  hielt ihn). Jetzt `onlyCopy` in `web-platform.ts`: erst `ifAvailable`; sonst fragt die neue Kopie über den
  BroadcastChannel `conan-money-app` („alive?“, 1,5 s, `ALIVE_WAIT_MS`); ohne Antwort übernimmt sie mit `steal`, sonst
  Karte mit „Hier öffnen“ (`steal`). Eine Kopie, der der Lock genommen wird (AbortError), lädt neu und findet die andere
  lebend (Karte). Stolperstein im Test: `Page.setWebLifecycleState frozen` hält in Chromium den BroadcastChannel der
  App-Seite nicht an; der Test bildet die stumme Kopie mit einer Seite nach, die den Lock hält und nicht antwortet.
- Älteres iPad mit Touch ID (Passkey ohne PRF): `prfSupported` (`getClientCapabilities`), `createPasskey(salt, askPrf)`
  gibt ohne PRF nur die Id; dann **Geräte-Schlüssel** (`newDeviceKey`: AES-256-GCM, nicht exportierbar, in IndexedDB
  `vault`/`device-key`; `VaultRecord.device` = Passkey-Id und versiegelter Datenschlüssel; `openWithDeviceKey`,
  `withDeviceKey`), freigegeben nach `passkeyCheck` (Assertion mit userVerification). `openByDevice` für Entsperren
  und `confirmOwner`. Texte „Face ID / Touch ID“ (`BIOMETRIC`). Tresore ohne Face ID / Touch ID: Angebot nach dem
  Entsperren mit Passwort, „Nicht mehr fragen“ (kv `__webBiometricDeclined`). „Passwort vergessen?“ löscht auch den
  Geräte-Schlüssel.
- Tests: `test/web-vault.test.ts` (Geräte-Schlüssel), `test/solana-dapp-wallet.test.ts` (neu, 3), `npm test` 311,
  `npm run test:web` 11 ✔ (neu: „Hier öffnen“, stumme Kopie, iPad ohne PRF mit virtuellem Passkey `hasPrf: false`),
  `npm run test:app` 142 ✔ (71 Prüfungen), `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0/0,
  signiert, Zertifikat geprüft. Nicht am Gerät.

### 1.24.1 (17.12.2026, Branch `claude/hopeful-meitner-6yexf5`)

Auftrag: „Die Solana dexes müssen auch hinzugefügt werden“ (gemeint: Reiter DEXe). `otherDex` ist jetzt
`DexId | ClmmDex`; `dexPicker` hängt Kacheln `.solana-dex-tile` für Orca und Raydium an (Zahl aus
`solanaView.positions.list`), `solanaDexCard` (`section.solana-dex`: Seite aus `SOLANA_DEXES` in
`solana-positions-ui.ts`, Merkmale, Text, „Pools im Finder“ mit Chain Solana, „Deine Positionen“) und darunter
`SolanaView.addSection()` (Hinzufügen per Adresse bzw. „Solana-Wallet einrichten“). Logos über DefiLlamas `orca` und
`raydium`. App-Test: 15 DEX-Kacheln, neue Prüfung „DEXe: Orca und Raydium“, Screenshot `22b-dexe-orca`; grün mit 142 ✔ (71 Prüfungen). `npm test` 307, Build mit `-Xlint:all`: 0/0, signiert, Zertifikat geprüft. Nicht am Gerät.

### 1.24.0 (17.12.2026, Branch `claude/hopeful-meitner-6yexf5`)

Auftrag: „Mantle und HyperEVM auch einbauen“ (die Chains mit gewrappten xStocks aus der Analyse zu 1.23.0).

- **Mantle** (5000, RPC rpc.mantle.xyz und mantle-rpc.publicnode.com, beide CORS `*`; rpc.mantle.xyz: `eth_getLogs`
  höchstens 10.000 Blöcke; Gas in MNT ≈ 50 gwei, `maxGasGwei` 0 wie Arc) mit DEX **Fluxion** (`fluxion`,
  `FLUXION_ADAPTER` = SushiSwaps Art: erster SwapRouter, Stufen 500/3000/10000, kein 100). Adressen aus
  fluxion-network.gitbook.io (developer-resources): NPM `0x2b70…8DB3` („Fluxion Positions NFT“), SwapRouter
  `0x5628…FAa0`, QuoterV2 `0x3E4e…14CE`, Factory `0xF883…737C`, WMNT `0x78c1…4cb8`; an der Chain geprüft (alle melden
  die Factory, Kurs 100 USDC → wSPYx). DefiLlama `fluxion-network`. Browser mit Wallet für app.fluxion.network.
  Gewrappte xStocks haben auf Mantle **andere Adressen** (wSPYx `0xc88f…4c02`, wQQQx `0xdbd9…2cea`).
- Fork: `FORK_CHAIN=5000 FORK_DEAL=1 npm run fork:anlegen` (Pool WMNT/USDC ist dünn: 4.000 MNT → 174 USDC; FORK_DEAL
  sucht jetzt den Speicherplatz des Guthabens selbst, Slot 9 passt auch hier): Kauf wQQQx, Position USDC/wSPYx 0,3 %
  mit 300 USDC, Rest ≈ 0,05.
- **HyperEVM nicht eingebaut:** Nest CL (`nest-cl`, Factory `0xF77B…b1F3`) ist Algebra Integral, `communityFee` 1000
  (alle Gebühren an die Voter), am Pool keine Algebra-Farm (`plugin().incentive()` = 0); die NEST-APR kommt aus Nests
  Backend (DefiLlama-Adapter liest blaze.nest.aegas.it). Ohne Nests Reward-Verträge verdiente eine Bot-Position nichts.
  Wenn gewünscht: Nests Gauge/Voter finden (Nest-Doku, Explorer), dann wie Blackhole einbauen.
- Tests: `npm test` (307), `tsc`, `npm run test:app` grün (140 ✔; Browser-Dialog jetzt 14 Seiten, 13 DEX-Kacheln),
  Fork Mantle (oben), `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0/0. Signiert, Zertifikat
  geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.23.0 (17.12.2026, Branch `claude/hopeful-meitner-6yexf5`)

Aufträge (mit Keystore und Screenshots der Web-App auf dem iPhone): „In iOS App werden wallet Positionen immer noch
nicht angezeigt / Habe aber auf aero bereits eine Position mit der wallet / weiter mit Übergabe und alles optimieren“,
dann (Foto der Chain-Auswahl im Pool-Finder) „Solana fehlt vollständig hier“.

**Ursache „Positionen fehlen“:** Auf dem iPhone lief noch eine Version vor 1.22.0 (die Karte „Noch keine Position“
hatte keinen Knopf „Positionen der Wallet suchen“). GitHub Pages lieferte 1.22.0 seit 16:34 UTC aus; die Web-App
suchte aber **nur über Optionen → „Nach Updates suchen“** nach einer neuen Version, nie von selbst.
- `web-platform.ts`: `checkForUpdate(quiet)` beim Start (nach 4 s), bei `visibilitychange` und per Intervall,
  höchstens alle 5 min (`UPDATE_LOOK_MS`); still ohne neue Version und bei Fehlern; mit neuer Version lädt
  `registration.update()` den neuen Service Worker vor. Die Oberfläche zeigt dann die Update-Karte und eine Meldung
  (`updateChanged`).
- `ui.ts` `findAndAddAll`: sucht DEX für DEX (`BOT_DEX_IDS`, Aero zuerst) und fügt Gefundenes sofort hinzu; der
  Knopf nennt den DEX (`searchingDex`). `autoFindPositions` setzt `try:<n>` vor der Suche und sucht auch weiter,
  wenn eine abgebrochene Suche schon Positionen hinzugefügt hat.
- Live geprüft (nur lesen): `stakedPositions` findet eine gestakte Aero-Position auf der Robinhood Chain in < 0,5 s
  (Factory dort `0xc63d…E136`, 181 Pools; Base `0x9CB2…7a76`, 822 Pools); alle RPCs der App erlauben CORS für
  `hanoi96international-gif.github.io`. Die echte Wallet des Nutzers ist nicht bekannt (nur `0x0BE8…D016` im
  Screenshot), nicht mit ihr geprüft.
- Stolperstein: Ein NFT-Transfer an einen Vertrag ist nicht immer Staken (EIP-7702-Wallets, Proxys); Staker findet man
  über das Event `Deposit(address,uint256,uint128)` (`0x1c8a…f211`) der Gauges. Robinhood-RPC: `eth_getLogs` ohne
  Adresse höchstens 30.000 Blöcke; base-rpc.publicnode.com höchstens 10 Adressen je Abfrage.

**Solana im Pool-Finder:**
- `pools.ts`: `solanaDex` (DefiLlama `orca-dex` → Orca, `raydium-amm` mit poolMeta „Concentrated …“ → Raydium),
  `FinderPool.solana`, Token = Mints, `chainId`/`bot` bleiben leer. `depositable` und `botOnly` lassen sie zu;
  `classify` nimmt eine Suchfunktion (`rwaTokenOnSolana` in `rwa.ts` über `RwaToken.solana.address`). Live:
  1.347 Solana-Pools (656 Orca, 691 Raydium), 33 mit ETF/Metall-Token.
- „Im Bot anlegen“ (`createFromFinder`) → `SolanaView.pairPoolsDialog` → `SolanaPositions.poolsForPair` (Raydium
  `pools/info/mint?mint1&mint2`, Orca `v2/solana/pools?tokensBothOf=a,b`, live geprüft), der Pool mit gleicher Gebühr
  und nächstem TVL zuerst (`.solana-pool.chosen`), dann `createDialog` aus 1.22.0.
- Meteora DLMM und Raydiums klassische AMMs bleiben draußen.

**ETFs (Frage „Es kann doch nicht sein, dass es nur so wenige tokenisierte ETF auf DEXen gibt“):**
- Analyse mit DefiLlama (17.12.2026): von 480 Katalog-Token haben 49 einen DEX-Pool, 36 ab 100 Tsd. $; je Emittent mit
  Pool ab 10 Tsd. $: Ondo 4/135, Reality 0/99, Dinari 5/78, xStocks 4/34, Robinhood 7/24, bStocks 1/15, Backed 0/9.
- **Fund: gewrappte xStocks** (wSPYx `0xe7e5…b540`, wQQQx `0x4c1a…01f7`, wSLVx `0xb842…a8c`; gleiche Adresse auf allen
  Chains, 18 Stellen) auf **X Layer** (Uniswap V3: WQQQX/USDC 2,5 Mio. $, USDG/WSPYX 2,2 Mio. $; 60 Bot-Pools, 18 mit
  ETF) und **Ink** (Uniswap V4 wQQQx/USDG 519 Tsd. $, wSPYx/USDG 345 Tsd. $; V3 wSPYx/USDG 0,05 % 62 Tsd. $). Auch auf
  Mantle, Ethereum (Metric), HyperEVM; nicht in der App.
- Neu: Chain **X Layer** (196, RPC rpc.xlayer.tech + xlayerrpc.okx.com, beide CORS `*`, Gas OKB ≈ 0,02 gwei, Explorer
  oklink) mit Uniswap V3 und V4; **Uniswap V3 und V4 auf Ink**. Adressen aus github.com/Uniswap/contracts
  `deployments/196.md` bzw. `57073.md`, an der Chain geprüft (NPM, SwapRouter02, QuoterV2 → Factory; V4 →
  PoolManager `0x360E…FB32`; Kurs 100 USDC → wQQQx). Preise: `prices.ts` '196' (WOKB, USDC/USDG/USD₮0), Ink + USDG.
  DefiLlama-Chain „Xlayer“ → '196' (angezeigt „X Layer“), GeckoTerminal `x-layer`.
- Katalog: `WRAPPED_XSTOCKS` und `EXTRA_POOLS` in `src/rwa.ts` (von Hand, `RWA_TOKENS`/`RWA_POOLS` jetzt aus `rwa.ts`
  importieren, nicht aus `rwa-data.ts`). `scripts/rwa-katalog.mjs` und `token-liste.mjs` kennen `x-layer` für den
  nächsten Lauf (nicht ausgeführt). Nicht geprüft: Uniswap-App-Slug für X Layer („Zum Pool“ nimmt DefiLlamas Link),
  ein Fork-Test auf X Layer/Ink.

**Tests:** `npm test` (307; neu „Solana in the finder“ in `test/pools.test.ts`, gewrappte xStocks in `test/rwa.test.ts`),
`tsc`, `npm run test:app` grün (140 ✔ = 70 Prüfungen, „8321 in 1110 Multicall3-Anfragen, 493 einzeln“; die Prüfung
„Neues Gerät“ wartet jetzt auf den Protokolleintrag, weil Positionen je DEX dazukommen), `npm run test:web` 8 ✔,
`FORK_CHAIN=196 npm run fork:anlegen` (12 OKB → 971,55 USDC, 50 USDC → wSPYx über USDG, Position WQQQX/USDC 0,05 %
mit 300 USDC, Rest ≈ 0,09) und `FORK_CHAIN=57073` (Position wSPYx/USDG 0,05 % mit 300 USDG, Rest ≈ 0,01).
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert,
Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

**Umgebung** (`env_017UvjgaNP1eUXaP1VAJ9LDp`, die Ids früherer Übergaben stimmen nicht mehr): in dieser Session
ergänzt hanoi96international-gif.github.io, die RPCs (Robinhood, base-rpc.publicnode.com, OP, Ink, Arbitrum/Polygon/
Avalanche/Unichain über publicnode, Unichain, Arc, base.drpc.org, 1rpc.io), api.orca.so, api-v3.raydium.io,
solana-rpc.publicnode.com, lite-api.jup.ag. Setup-Skript lief (`/opt/conan-tools`, `node_modules`).

### 1.22.0 (released 17.12.2026 nachts, Branch `claude/affectionate-ptolemy-suli0r`)

Auftrag (mit Keystore): „Weiter mit Übergabe / Bitte beachte das es für Solana mehrere branches gibt / Bitte alle
Ergebnisse überprüfen und nun korrekt umsetzen / Dann die App bauen“.

**Zwei parallele Branches** für Solana-Positionen:
- `claude/elegant-wozniak-dsuaoe` (Orca und Raydium mit Oberfläche, WIP-Commit 638412c): **Basis**, ganz enthalten.
- `claude/festive-ramanujan-5i6cty` (3 Commits 463bfd4, 9a60d63, 958e23f; nur Raydium, Kern in LiteSVM getestet):
  **bewusst nicht gemergt**. Inhalt neu auf der Basis umgesetzt, das LiteSVM-Gerüst übernommen und ausgebaut.

**Inhalt** (`src/solana/whirlpool.ts`, `raydium-clmm.ts`, `clmm.ts`, `clmm-plan.ts`, `clmm-math.ts`,
`src/app/solana-positions.ts`, `solana-positions-ui.ts`):
- Bot-Kern für Solana: Aufträge `rebalance | compound | create | increase` (`SolanaJob`), jede Transaktion mit den
  Änderungen aus ihrer Simulation vor dem Senden gespeichert (`job.out`), Budget erst nach Ankunft; abgelaufene
  Transaktion mit vergessenem Status entscheidet die Chain (`positionMark`, neues Positionskonto, Guthaben des
  verkauften Tokens). Nachlegen (Rest ≥ 0,5 %, höchstens 2-mal), schnelle Wiederholungen 3/10 s, dann Pausen 5/15/30/60
  min. Raydium-Pool-Status (Byte 389, `raydiumAllows`) wird beachtet. Orca behält beim Rebalance das NFT
  (reset_position_range), Raydium schließt und öffnet neu (close_position braucht das Pool-Konto, wenn das NFT
  eingefroren ist).
- **Miete fehlender Tick-Arrays** von der Chain (`SolanaRpc.rentExempt`, `getMinimumBalanceForRentExemption`): am
  17.12.2026 kosten 10.240 Byte (Raydium) 0,0267 SOL, ältere Arrays halten noch 0,0722 SOL (Miete wurde 2026 gesenkt).
- Oberfläche: „Erhöhen“ und „Verringern“ (10/25/50/75/100 %) an der Positionskarte.

**Tests:** `npm test` (305), `tsc`, `npm run e2e:solana` (neu; LiteSVM mit den echten Programmen von Orca und Raydium
und Konten von Mainnet: `e2e/solana-artefakte.ts` lädt sie einmal, `SOLANA_REFRESH=1` neu; braucht
`NODE_USE_ENV_PROXY=1`): `solana-clmm-test.ts` 42 Prüfungen, `solana-positions-test.ts` 16 Prüfungen (Anlegen,
Rebalance, Compound mit Reward, Erhöhen, Verringern, Auflösen, Absturz mit vergessenen Signaturen, gesperrter Pool,
hinkender Knoten, zwei neue Tick-Arrays). `npm run test:app`: ganz grün, 140 ✔ (70 Prüfungen), „12794 in 1164 Multicall3-Anfragen, 514 einzeln“; zwei Prüfungen
aus dem WIP-Branch suchten Meldungen der Seite unter den Android-Toasts (`__toasts`) und sind korrigiert (`.toast` in der
Seite bzw. Protokoll).
`assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert,
Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

**Umgebung** (`env_01HpbdDU33BWccBuRtRC5nJt`): ergänzt solana-rpc.publicnode.com, api.orca.so, api-v3.raydium.io.

### 1.21.0 (released 17.12.2026 abends, Branch `claude/festive-ramanujan-5i6cty`)

Aufträge: „Alles erledigen / Solana hat aber nicht nur Jupiter als Quelle“, dann „Läuft, weiter mit allem“ (GitHub
Pages ist an, die Web-App läuft) und „Weiter“. Umgesetzt: Solana in Stufen (Wallet, Tausch über mehrere Quellen,
Bridge; Positionen fehlen noch), Ramses V3 als DEX, Metric geprüft und bewusst nicht eingebaut.

**Solana** (ohne `@solana/web3.js`, nur `@noble/curves`/`@noble/hashes`; Aufbau in der README unter „Für
Entwickler“):
- Kern `src/solana/`: Base58, Schlüssel wie Phantom (SLIP-0010, m/44'/501'/n'/0'; „Konto 1“ = Index 0), Nachrichten
  legacy und v0 mit Lookup-Tables, RPC über mehrere Knoten, `guard.ts` (`checkMessage`, `checkSimulation`).
- Tresor: `vault-secret.ts` speichert den EVM-Schlüssel, optional danach `\nsolana:` + Solana-Schlüssel
  (`packKeys`/`unpackKeys`). Beim Einrichten aus einer Seed-Phrase kommt das Solana-Konto mit derselben Nummer mit.
- App: Karte „Solana“ auf der Übersicht (Einrichten über Seed-Phrase, Schlüssel oder neu; Empfangen, Senden,
  Tauschen; „Mehr“ → Schlüssel anzeigen/entfernen), Reiter Swap mit drittem Modus „Solana“ (`SwapMode` `solana`),
  ETF-Karte mit Knopf „Auf Solana kaufen“ (`.etf-buy-solana`), Bridge mit Solana (Relay-Chain 792703809, SOL =
  `11111111111111111111111111111111`) in beide Richtungen.
- **Tausch-Quellen:** Jupiter (lite-api.jup.ag, ohne Schlüssel), Raydium (transaction-v1.raydium.io, api-v3), Relay.
  Alle gleichzeitig, die meisten Token gewinnen. Erlaubte Programme je Quelle `SOURCE_PROGRAMS`; die Simulation
  beobachtet nur die beschreibbaren Konten der Wallet (`watchList`). **OpenOcean** antwortete aus der Sandbox mit 403
  (nicht eingebaut; die Sperre nicht mit gefälschten Headern umgehen, das wurde zu Recht abgelehnt).
- **Stolpersteine Solana-RPC (am 17.12.2026 live gesehen):** solana-rpc.publicnode.com lehnt `getTokenAccountsByOwner`
  ab und gibt höchstens 10 Konten je `getMultipleAccounts` (deshalb Bündel zu 10, Token-Guthaben dann über Jupiters
  `/ultra/v1/holdings`); `simulateTransaction` nimmt nur so viele Adressen in `accounts`, wie die Transaktion Konten
  hat („Too many accounts provided; max 2“); api.mainnet-beta.solana.com antwortet Anfragen aus dem Browser mit 403
  „Access forbidden“ (die Web-App nimmt nur publicnode). Raydiums Router baute manchmal Transaktionen, die in der
  Simulation scheitern („NotEnoughTickArrayAccount“, CLMM): Die App zeigt das als Fehler dieser Quelle, die anderen
  bleiben.
- Im App-Test: `e2e/solana-mock.ts` (`SolanaMock`) spielt Solana im Speicher (Guthaben, Token-Konten, Simulation,
  Senden mit Prüfung der Unterschrift, ein Tausch-Programm unter Jupiters Adresse); Jupiter, Raydium und Relay
  antworten über `__apiRequest` (Raydium ROUTE_NOT_FOUND, Relay „No routes found“).

**Ramses V3** (Robinhood Chain, `ramses-v3`):
- Gleicher Code wie Pharaoh (github.com/RamsesExchange/ramses-v3-contracts; POOL_INIT_CODE_HASH
  `0x892f127e…c685` passt zu den Pools). Adressen in `dexes.ts` (Position-Manager `0x2eBd…6590`, SwapRouter
  `0xFCBB…D2Ae`); Voter 0, also keine Rewards (`RAMSES_V3_ADAPTER` = Pharaoh ohne `positionRewards`).
- **Kein Quoter auf der Chain:** `src/swap-quoter.ts` legt `scripts/quoter/SwapQuoter.sol` (solc 0.7.6) per
  State-Override an `0x…5a3e5a` und ruft ihn mit `eth_call` (der Robinhood-RPC und anvil können State-Overrides).
  Solche Aufrufe haben drei Parameter und laufen deshalb nicht über Multicall3. Der Quoter geht mit jedem Pool mit
  `uniswapV3SwapCallback` (nicht PancakeSwap: anderer Callback).
- 7 Ramses-Pools mit ETF-Token in `RWA_POOLS` (218 Einträge; `scripts/rwa-pools.ts` nimmt jetzt `keyedByTickSpacing`).
  Browser mit Wallet für www.ramses.xyz und ramses.xyz, Logo über DefiLlamas `ramses-cl-v2`.

**Metric** (geprüft 17.12.2026, nicht eingebaut): große ETF-Pools (QQQB/USDT 588 Tsd. $ BSC `0xff2857Ee…676D`,
QQQ/USDG 415 Tsd. $ Robinhood `0x74f5f207…5774`, SPY/USDG 342 Tsd. $ Robinhood `0x13783E80…E666`, PAXG/USDC
313 Tsd. $ Ethereum `0xdBE13620…f334`, XAUt/PAXG 98 Tsd. $ Ethereum; SPYB/USDT und XAUT0/USDT auf BSC). Der Pool
`0x74f5…5774` hat 20.024 Byte Code ohne einen der Selektoren token0, token1, slot0, liquidity, factory, getActiveId,
getReserves, tickSpacing, fee, getBinStep, getTokenX, positions, owner, implementation, globalState (alle revertieren).
Ein eigener, nicht veröffentlichter Pool-Typ; ohne Quelltext gibt die App dort kein Geld hinein.

**Umgebung** (Id `env_01AQLqryzTsPAUeviujCdrU5`): in dieser Session ergänzt solana-rpc.publicnode.com,
api.mainnet-beta.solana.com, lite-api.jup.ag, transaction-v1.raydium.io, api-v3.raydium.io,
open-api.openocean.finance, api.relay.link, api.orca.so, dlmm-api.meteora.ag (zusätzlich zu den Hosts unter 1.20.0).
Das Setup-Skript lief (`/opt/conan-tools`, `node_modules`, e2e-Artefakte waren da). Der Keystore kam aus dem
Scratchpad der Session davor (`keys/`); in einer neuen Session ist er weg.

**1.21.1** (versionCode 42, gleich danach): nur CSS. Im Tausch auf Solana stand „Du bekommst …“ grau, weil
`.solana-plan` die Klasse `.swap-out` des EVM-Tauschs mitbenutzt (dort grau bis zum Kurs, `white-space: nowrap`);
`.solana-plan .swap-out` setzt jetzt Farbe und Umbruch. Geprüft mit `preview-css.mjs 40-solana-tauschen`, Build mit
`-Xlint:all` (0/0), signiert, Zertifikat geprüft.

Tests für 1.21.0:
- `npm test` (292; neu `test/solana.test.ts`, `test/solana-app.test.ts` mit echten Antworten von Jupiter, Raydium
  und Relay, Ramses in `dex-adapter.test.ts` und `browser-wallet.test.ts`) und `tsc`.
- `npm run test:app`: grün, 134 ✔ (67 Prüfungen), „6842 in 909 Multicall3-Anfragen, 483 einzeln“. Neu: Solana-Wallet
  aus der Seed-Phrase, Senden (Gebühr 11000 Lamports), Tausch SOL → USDC über Jupiter mit Raydium und Relay im
  Vergleich, „Auf Solana kaufen“, 13 Browser-Seiten und 12 DEX-Kacheln (mit Ramses). Screenshots
  `39-solana-wallet`, `40-solana-tauschen`. Vorher `npm run build:web`.
- `npm run test:web`: 8 ✔.
- `npm run e2e:uniswap` (U1–U5 und neu: der eigene Quoter rechnet in beiden Richtungen wie der QuoterV2).
- `FORK_CHAIN=4663 FORK_DEXES=ramses-v3 npm run fork:anlegen`: Ramses SPY/USDG CL1 mit 300 USDG, Rest ≈ 0.
- `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert,
  Zertifikat geprüft.
- Nicht erneut: `npm run e2e` (Aero), `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4` (Rebalancer, Engine und Trader
  unverändert). Nicht am Gerät, nicht mit echtem Geld auf Solana (nur Simulation und Mock).

### 1.20.0 (released 17.12.2026, Branch `claude/festive-ramanujan-5i6cty`)

Auftrag: „Weiter“ nach 1.19.0, also die ETF-Analyse (Wortlaut unter „Als Nächstes: vollständige Analyse …“).

Inhalt:
- **Katalog** (`scripts/rwa-katalog.mjs`, jetzt `NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs <cache>`, weil
  `scripts/rwa-pools.ts` den DEX-Code aus `src/` nimmt): 480 Token (vorher 437), 57 ab 10 Tsd. $ Liquidität.
  - **Ganze Liste von CoinGecko** (`coins/list?include_platform=true`, 20.782 Coins): Token mit `ISSUER_MARK` im Namen
    (xStock, Ondo, Dinari, bStocks, Reality, aStock, Backed, Robinhood, Backpack, ST0x) und `FUND` oder `PHYSICAL`,
    auf einer Chain der App, nicht gehebelt, keine Firma. 51 Fonds kamen so dazu; Marktdaten über
    `coins/markets?ids=` in Bündeln zu 100. `EXTRA_IDS` neu: paxgy, unitas-gold (XGLD), gram-platinum.
  - **Firmen raus** (`isCompany`: `COMPANY` ohne `FUND_WORD`): MSCI, Nasdaq Inc., S&P Global, Digital Realty, VIDA
    Global („global x“ im Namen; `FUND` hat jetzt `global x\b`). „Nasdaq xStock“ (QQQx) bleibt ein Fonds.
  - **Pools:** `dexscreenerTokens` liefert jetzt alle Paare je Token (`pairs`). Jedes Paar ab `POOL_MIN_USD` (1.000 $)
    prüft `checkPools` an der Chain: V3-artig über `pool.factory()` gegen `factoryOf` jedes DEX der Chain, dann
    token0/token1/fee/`poolKey`; V4 über `poolKeys` des PositionManagers (nur Pools mit einer Position dieses
    Managers), `hookProblem`, dynamische Gebühr über `StateView.getSlot0`. Gebühr über 3 % fällt weg. Ergebnis je Pool
    im Cache (`pool-<chain>-<adresse>.json`, null = nicht für den Bot). Am 17.12.2026: 394 Pools, **211 für den Bot**
    (Uniswap V3 83, V4 79, PancakeSwap V3 32, Aero 16, up. 1; Robinhood 73, Ethereum 65, BSC 53, Base 17, Arbitrum
    3), 93 mit Gold/Silber. Ausgabe `RWA_POOLS` (`RwaPool` in `src/rwa.ts`).
  - **Solana:** `tokens/v1/solana` (je 30 Mints) für Token mit Solana-Adresse in CoinGecko; `RwaToken.solana`
    (Adresse, Liquidität, DEXe) nur ab 1.000 $. 11 Token: QQQx 2,3 Mio. $, XAUt0 539 Tsd., SPYx 367 Tsd., VNXAU 225
    Tsd., GLDx 145 Tsd., XAUM 126 Tsd., PAXG 110 Tsd., TQQQx 66 Tsd., USOon 55 Tsd., SPYon 12 Tsd., SLVx 3 Tsd.
  - Lauf am 17.12.2026: gut eine Stunde, fast nur wegen CoinGeckos 429 (jede Abfrage bis zu 12-mal im
    Minutenabstand). Der Cache lag im Scratchpad (weg mit der Session).
- **App:** `src/app/rwa-market.ts` fragt vor GeckoTerminal DexScreener nach den Pools aus `RWA_POOLS` ohne Aero und up.
  (`dexscreenerPools`; die kommen mit Rewards aus der Quelle „Chain“): `latest/dex/pairs/{chain}/{≤30 Adressen}`,
  400 ms Pause, etwa 10 Abfragen. `parseDexscreenerPools` baut `FinderPool` mit Quelle `dexscreener`, Gebühr aus dem
  Katalog, APR = Volumen 24 h × Gebühr / TVL. Die Pools gehen sofort an den Pool-Finder (`onLoaded`), GeckoTerminals
  Zahlen gewinnen für denselben Pool. Ohne Antwort von DexScreener bleiben dessen Pools vom letzten Mal.
  `api.dexscreener.com` in `Http.java` und `web-platform.ts` (`API_HOSTS`; CORS `*`, aus der Sandbox geprüft).
- **ETF-Karte:** Zeile `.etf-solana` (Solana-Logo, Liquidität, DEXe, „nur zur Info: Die App hat kein Solana-Wallet“).
- README: „Neu in 1.20.0“ im ETF-Abschnitt und im Pool-Finder, Absatz für Entwickler.

**Recherche (17.12.2026, nur lesen):**
- **Ramses V3 auf der Robinhood Chain** (gleicher Code wie Pharaoh, Pools nach Tick-Spacing): Factory
  `0xE0c4ceb92d08CA985bB70fe0a22fEb121A9854A8` (Voter 0, also keine Rewards), Pool-Deployer
  `0x4b37359BF291AbE8453692DB58d515a8b013Dca9`, Position-Manager `0x2eBd7B85a4E08D5B508b04BA147976C94afE6590`
  („Ramses V3 Non Fungible Position“, WETH9 `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73`), SwapRouter
  `0xFCBBe2Af83F94e7E2a9C35a535B3A04719aFD2Ae`, accessHub `0x83341F891f898cb5E0cacC8a70501BBa83d9CecF`; Tick-Spacings
  1/5/10/50/100/200 → Gebühren 100/250/500/3000/10000/20000. **Kein Quoter gefunden** (RPC ohne Archiv, die Getter
  des Hubs nennen keinen). Deshalb nicht als DEX eingebaut; mit Quoter wäre es ein Adapter wie `PHARAOH_ADAPTER`.
- Robinhood-RPC: `eth_getLogs` höchstens 100.000 Blöcke mit Adress-Liste und 10.000 Logs je Abfrage.
- Weitere ETF-Token, die es gibt, aber ohne Liquidität: die neuen xStocks (VOOx, SGOVx …), Krypto-Körbe CDETI, CAI,
  ARBI, LOCKON; MEMEX hat 16 Tsd. $.

**Umgebung** (Stand 17.12.2026, laut `get_environment`, Id `env_01AQLqryzTsPAUeviujCdrU5`): in dieser Session ergänzt
api.dexscreener.com, rpc.mainnet.chain.robinhood.com, earn-service.kyberswap.com, api.merkl.xyz,
rpc-gel.inkonchain.com (zusätzlich zu den Hosts unter 1.19.0). Setup-Skript wie unter 1.19.0. Für einen schnelleren
Katalog-Lauf: Demo-Schlüssel von CoinGecko über `request_credential` (siehe 1.18.0).

Tests für 1.20.0:
- `npm test` (276; neu in `test/rwa.test.ts`: `parseDexscreenerPools` mit echter Antwort
  `test/fixtures/dexscreener-pairs.json`, `RwaMarket` fragt DexScreener zuerst und behält dessen Pools ohne Antwort)
  und `tsc`.
- `npm run test:app`: grün, 128 ✔ (64 Prüfungen), „6940 in 900 Multicall3-Anfragen, 480 einzeln“. Neu: DexScreener
  antwortet für GLD/USDG (Fixture), die GLD-Karte zeigt „USDG/GLD · Uniswap V3“ mit APR (Screenshot
  `13i-etf-dexscreener`). **Vorher `npm run build:web`:** `test:app` baut nicht selbst, sonst testet er das alte
  `dist/web/app.js` (so lief der erste Versuch ins Leere).
- `npm run test:web`: 8 ✔.
- `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert,
  Zertifikat geprüft.
- Nicht erneut: e2e-Suiten und Forks (Bot-Kern, Trader und DEX-Adapter unverändert). Nicht am Gerät geprüft.

### 1.19.0 (released 16.12.2026 nachts, Branch `claude/festive-ramanujan-5i6cty`)

Entstanden in zwei Sessions. Die erste (Branch `claude/confident-gauss-qezdi3`, ganz enthalten) hatte die Aufträge
(mit Screenshot des Swap-Reiters: USDG → SPY auf der Robinhood Chain, „Bester Weg: Uniswap V4 0,01 %“):
- „Weiter mit Übergabe / Versuch dieses Mal alles zu lösen / Nimm ebenfalls Design Änderungen mit auf / Position
  erhöhen, verringern und claimeb soll auch endlich umgesetzt werden / Bei swap schlägt der uniswap Pool immer fehl /
  Weiter ist das etf Thema wichtig“.
- „Zap in und zap out mit einem beliebigen vorhandenen Token / Das umwandeln soll dann automatisiert sein“.

Die zweite (diese): „Weiter mit Übergabe / Zusätzlich wird irgendwie eine iOS Version benötigt zur Not über Umwege“,
dazu hat der Nutzer den Keystore hochgeladen (lag im Scratchpad, ist mit der Session weg).

Inhalt:
1. **ee22648 Swap über Uniswap V4 auf der Robinhood Chain repariert:**
   - Der UniversalRouter dort (universal-router ≥ 2.2) hat in `ExactInputSingleParams` das Feld
     `uint256 minHopPriceX36`. Die App schickte das alte Format, deshalb scheiterte jeder V4-Tausch.
   - `UniswapV4.hopPrice` erkennt den neuen Router am Fehler-Selektor `0x4713c18b` in seinem Code
     (`routerChecksHopPrice`). `v4SwapCall` (Trader) und `v4SwapData` (Rebalancer) setzen das Feld dann auf 0.
   - Fork-Test: `FORK_CHAIN=4663 npm run fork:anlegen` tauscht jetzt auch USDG → SPY (`ForkChain.swaps`).
2. **7b279b2 Erhöhen, Verringern, Abholen mit Zap in und Zap out:**
   - Rebalancer: `requestIncrease(a0, a1, {now})`, `requestDecrease(share, {to, zapTo, now})`, `requestClaim(zapTo)`,
     `cancelRequest()`, `userPending`, `takePayout()`. `kind: 'decrease' | 'claim'`; Erhöhen ist ein Compound mit
     `added0/added1`. Neuer Schritt `claim` (`stepClaim`): Aero `claimEmissions(account, recipient, ids)`, up.
     `getReward(id)`, Farm über `collectData`, Pharaoh über `claimCall`, V4 `withdrawData` mit Liquidität 0, sonst
     `collect`. Reihenfolge in `tick`: exit → decrease → claim → increase → Stake-Schalter. Es läuft immer nur ein
     Auftrag (`assertFree`), auch im Beobachten-Modus und über der Gasgrenze (`userOperation`).
   - Mindest-Stakezeit (Aero, `waitsForStakeTime`): Erhöhen und Verringern warten bis zu ihrem Ende (Notiz an der
     Karte); „Nicht warten“ (`now`) warnt und geht sofort. Abholen wartet immer, sonst verfielen die AERO.
   - Gewinn/Verlust: Erhöhen zählt als negative, Verringern und Abholen als positive Auszahlung (`recordPoolPayout`).
   - **Zap out:** Mit `zapTo` (Adresse oder 'native') speichert der Bot `state.payout`. Die Engine reicht es nach jeder
     Prüfung an `onPayout` weiter (`handOverPayout`), die Oberfläche an `ZapQueue` (`src/app/zap.ts`, Speicher
     `zapQueue`). Getauscht wird über den `Trader` (bester Weg aller DEXe und Aggregatoren, auch über einen
     Zwischen-Token); WETH → ETH wird 1:1 umgewandelt. Ein Token bleibt im Wallet, wenn er weniger als das Doppelte
     seines Gases wert ist, beim Tausch mehr als 3 % verlöre (`ZAP_MAX_LOSS_PERCENT`) oder dreimal scheiterte.
     Aufträge älter als 7 Tage fallen weg; während eines Rebalance auf der Chain wartet die Warteschlange.
   - **Zap in:** Erhöhen mit jedem Token des Wallets. Token des Paars gehen direkt hinein, ETH wird bei einem
     WETH-Pool umgewandelt (`trader.wrapNative`). Jeder andere Token wird erst in den Pool-Token getauscht, der mehr
     bringt (`zapInPlan`, Dialog „Tauschen und Position erhöhen?“), dann folgt `requestIncrease`.
   - Oberfläche (`ui.ts`): An der Positionskarte `.position-ops` (Erhöhen, Verringern, Abholen) bzw.
     `.position-request` („… wartet“, Knopf „Abbrechen“). Dialoge `increaseDialog`, `decreaseDialog` (Chips 10, 25,
     50, 75 %; 100 % öffnet „Auflösen“), `claimDialog`, `exitDialog`. Alle mit „Auszahlen als“ (`payoutField`): beide
     Token behalten; ein Pool-Token (der Bot tauscht im Pool der Position); Gas-Coin, Stablecoins, Token des Wallets
     oder „Anderen Token wählen …“ (Zap out). Hinweis `.zap-notice` auf der Übersicht, eigene Symbole im Verlauf,
     CSS in `web/style.css`.
   - README: Abschnitte „Erhöhen, Verringern, Abholen“, „Mindest-Stakezeit (Aero)“, „Zap“ und ein Absatz für
     Entwickler.
3. **Zap in im App-Test repariert:** Der Trader las Guthaben am `readTag` (Block der letzten eigenen Transaktion, 60 s
   lang) und übersah Token, die danach eingingen („So viel AERO hat die Wallet nicht“). `heldBalance` in `trader.ts`
   nimmt das Größere von `readTag` und neuestem Block (Prüfung in `prepareSwap`, `walletBalance`, `poolInfo`,
   `planCreate`); die Differenzen vor/nach einem Tausch lesen weiter `balanceOf` wie bisher.
4. **Web-App für iPhone und iPad** (PWA, GitHub Pages aus `docs/` auf main):
   - `src/app/web-platform.ts` baut im Browser dasselbe `AeroNative` wie `NativeBridge.java`, danach startet `main.ts`
     unverändert (`start()` exportiert; `__AERO_WEB__` verhindert den Selbststart im Web-Build). Einstieg
     `src/app/web-main.ts`.
   - Speicher: IndexedDB `conan-money` (Stores `kv` und `vault`), beim Start in eine Map gelesen, jede Änderung gleich
     geschrieben; `storageSet` meldet false nach einem Schreibfehler. `navigator.storage.persist()`.
   - Netz: `fetch` (credentials omit, keine Umleitungen); `httpPost` nur https bzw. http auf localhost, `httpRequest`
     nur die Hosts von `Http.java`. `yieldPools` holt DefiLlama und filtert wie `Yields.java` (`filterYields`).
   - Tresor `src/app/web-vault.ts`: zufälliger Datenschlüssel, verschlossen mit dem Passwort (PBKDF2-SHA256, 600.000
     Runden, mindestens 8 Zeichen) und wahlweise mit der PRF-Ausgabe eines Passkeys (HKDF, „Face ID“, iOS 18), jeweils
     AES-256-GCM mit dem Zweck als zusätzlichen Daten. „Passwort vergessen?“ löscht den Tresor.
   - Sperre (`lockStatus`/`setLock` in kv `__webLock`, Standard an, 60 s, Transaktionen bestätigen) und
     `authenticate` über eine Überlagerung `.overlay.web-lock` (Face ID oder Passwort).
   - Kein Hintergrund: `cycleEnd` plant den nächsten Lauf mit `setTimeout`; `visibilitychange` ruft
     `onResume`/`onPause`, holt einen überfälligen Lauf nach und sperrt nach der Zeit. „Bildschirm anlassen“ über die
     Screen Wake Lock API. Web Locks: eine zweite Instanz zeigt „Schon geöffnet“.
   - Service Worker `web/pwa/sw.js`: App-Dateien im Cache (Version = versionCode + Hash), Logo-Dienst `logo?src=…`
     (Hosts und 400 KB wie `Logos.java`, 30 Tage), Benachrichtigungen über `registration.showNotification`, Update:
     `version.json` → „Update verfügbar“, „Jetzt aktualisieren“ aktiviert den neuen Worker und lädt neu.
   - `openBrowser` öffnet Safari (ohne Wallet der App), `walletConfirm` lehnt ab.
   - Oberfläche (`ui.ts`, `isWeb()` = `backgroundStatus().web`): Texte für Tresor/Face ID statt Android-Keystore,
     Karte „Bot und Benachrichtigungen“ mit „Bildschirm anlassen“ und Erklärung, warum nichts im Hintergrund läuft,
     Hinweis „Zum Home-Bildschirm hinzufügen“, Update-Texte.
   - Dateien `web/pwa/` (index.html mit CSP, check.js für zu alte Browser, manifest, Icons aus dem Foto der Katze);
     `scripts/build-web.mjs` baut `dist/pwa` (target safari16); `scripts/release.mjs` kopiert es nach `docs/` (mit
     `.nojekyll` und den Neuerungen in `docs/version.json`).
   - README: Abschnitt „iPhone und iPad (Web-App, ab 1.19.0)“, Absatz für Entwickler.
   - Sicherheit (dem Nutzer gesagt): Updates der Web-App prüft keine Signatur; wer ins Repository schreiben kann,
     kann sie ändern (Zwei-Faktor-Anmeldung für GitHub). Der Ursprung `hanoi96international-gif.github.io` gilt für
     alle Pages-Repositorys des Kontos; der Tresor bleibt ohne Passwort/Passkey trotzdem zu.

Tests für 1.19.0:
- `npm test` (274; neu `test/web-vault.test.ts` mit 5 Tests: Tresor, Passkey, vertauschte Teile, Passwort-Regeln,
  `filterYields`) und `tsc`.
- `npm run test:app` auf dem Endstand: grün, 128 ✔ wie bisher gezählt (64 Prüfungen; jede steht zweimal im Log),
  „6829 in 888 Multicall3-Anfragen, 484 einzeln“. Neu grün: Zap in mit 300 AERO, Zap out von 20 % in AERO.
- `npm run test:web` (neu): 8 ✔ (Tresor mit Passwort und Face ID über einen virtuellen Passkey mit PRF, Schlüssel nur
  verschlüsselt in IndexedDB, zweiter Tab „Schon geöffnet“, Bestätigen mit Passwort, Service Worker und Logo-Dienst,
  Entsperren nach dem Neuladen, DefiLlama-Filter, Optionen). Screenshots `web-1-tresor` bis `web-5-optionen`.
- `npm run e2e` (Aero, A–I, S, T, L, X, P): 60 ✔, auch P3 (Staub beim Wieder-Staken erlaubt).
- `npm run e2e:uniswap-v4` (V1–V7) nach der Änderung am Trader erneut grün.
- `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert,
  Zertifikat geprüft (SHA-256 wie unten).
- Aus der ersten Session (Code seitdem nur im Trader geändert): `e2e:uniswap`, `e2e:pancake`, `e2e:sushi` (U1–U5).
- Nach dem Release nur noch Texte der Web-App geändert (Schalter „Bot“ statt „Bot im Hintergrund“, Hinweis ohne
  „Browser“; Zweige über `isWeb()`), `docs/` neu, `test:web` und `npm test` erneut grün. Die APK in `release/` ist aus
  dem Stand davor gebaut; für Android ändert sich dadurch nichts.
- Nicht geprüft: am Handy, in Safari auf einem echten iPhone (nur Chromium mit iPhone-Maßen), GitHub Pages live
  (muss der Nutzer erst einschalten), CORS der Dienste außerhalb der Allowlist.

**Umgebung** (Stand 16.12.2026 nachts, laut `get_environment`):
- Persönliche Umgebung „Trading-bot-“, Id `env_01AQLqryzTsPAUeviujCdrU5` (die Ids früherer Übergaben stimmen nicht
  mehr). **Das Setup-Skript hat diesmal funktioniert:** `/opt/conan-tools` (Android-SDK, Gradle 8.14.9, Foundry, solc
  0.7.6, `maven-mirror.gradle`, `xlint.gradle`), `node_modules`, `android/local.properties` und die e2e-Artefakte
  waren beim Start da.
- Erlaubt außer Paket-Registries und GitHub: dl.google.com, mainnet.base.org, ethereum-rpc.publicnode.com,
  arb1.arbitrum.io, bsc-rpc.publicnode.com, yields.llama.fi, api.coingecko.com, api.geckoterminal.com,
  pancakeswap.finance, pancake.xyz, www.pancake.xyz.
- Für die ETF-Analyse fehlen u. a. api.dexscreener.com, earn-service.kyberswap.com, api.merkl.xyz,
  polygon/avalanche-RPCs, rpc.mainnet.chain.robinhood.com, rpc-gel.inkonchain.com und der RPC von Arc. Mit
  `update_environment` vorschlagen. CoinGecko drosselt ohne Schlüssel stark (siehe 1.18.0, Demo-Schlüssel über
  `request_credential`).

### Releases und Branches

Das aktuelle Release ist **1.62.0** (versionCode 90: Pool-Wechsler und Zins-Optimierer auf Solana, zu enge Meteora-Pools scheiden aus, Unichain-APR ohne Protokollanteil); davor **1.61.0** (versionCode 89: Sparplan, Kurs-Order und Gas-Wächter auf Solana, Dollar bei Jupiter Lend verzinsen, Hinweis auf bessere Solana-Pools, neue Token-Liste und neuer ETF-Katalog); davor **1.60.0** (versionCode 88: Uniswap-V4-Positionen jedes Alters gefunden, viele neue Pools im Pool-Finder, Gebühren ungestakter Fables-Positionen, Gebühren-Pools von Thena und KittenSwap, SOL staken, kompakter Reiter Pools, schnellerer Start); davor **1.59.0** (versionCode 87: offene Merkl-Rewards auf der Übersicht anzeigen und abholen, Ernte-Bot tauscht auch Rewards aus Hüllen, alle Merkl-Kampagnen im Pool-Finder); davor **1.58.0** (versionCode 86: Solana-Positionen mit Wartezeit, Tageslimit, „Range & APR“, Range und Compound automatisch, SOL-Nachkauf und Positions-Schutz); davor **1.57.0** (versionCode 85: wenig Gas ohne Anhalten, Rewards nur getauscht, wenn es lohnt, Compound automatisch nach Gas, Pool-Wechsler über Chains); davor **1.56.0** (versionCode 84: Pool-Wechsler zieht eine Position von selbst in einen klar besseren Pool desselben Paars um); davor **1.55.0** (versionCode 83: Range-Optimierer, Netto-APR je Breite, Range „Automatisch“); davor **1.54.0** (versionCode 82: kein „execution error“ mehr durch Nodes, die einen Block hinterher sind, Reverts in Worten, enge Ranges nie am Rand und vor dem Anlegen neu um den Preis, Rebalance nach 30 s, schnellere Quittungen, Funding-Carry, Reward-Tausch in zwei Schritten, PHAR/RAM in der APR, PancakeSwap auf der Robinhood Chain); davor **1.53.0** (versionCode 81: Branch `claude/bold-dirac-3hmh3t` zusammengeführt, Stops ohne Tageslimit, Rest des Tageslimits beendet keine Order mehr, Zins-Optimierer wechselt über dem Limit je Aktion, Perps-Stop erst neu gesetzt, Meteora-Suche blättert zurück); davor **1.52.0** (versionCode 80: Sparplan-Termine auf die Minute, Erinnerung und Warnung bei zu wenig Guthaben, Portfolio-Regel 3); davor **1.51.0** (versionCode 79: Schwachstellen der Bots behoben: verlorene Perps-Antwort übernommen, Stop sofort und vor der Liquidation, „Alle Positionen schließen“, keine doppelte Aktion nach einer Transaktion ohne Bestätigung, Schützendes ohne Tageslimit); davor **1.50.0** (versionCode 78: Portfolio-Trader auf Hyperliquid Perps mit Hebel bis 3×, Shorts und Stop an der Börse; Logos der Solana-Pools); davor **1.49.0** (versionCode 77: „APR je Range“ im Pool-Finder auch für Orca, Raydium und Meteora); davor **1.48.0** (versionCode 76: Positionen auf Meteora DLMM (Solana) im Bot, im Pool-Finder und im Reiter DEXe); davor **1.47.0** (versionCode 75: Mengen, Preise und Dollarwerte der xStocks auf Solana mit ihrem Faktor „Scaled UI Amount“); davor **1.46.0** (versionCode 74: Fables-Positionen über die Logs der Robinhood Chain gefunden, auch in der Web-App, die Suche setzt nach einem Abbruch fort); davor **1.45.0** (versionCode 73: mehr Farben, eine Farbe je Bereich und Reiter, farbige Schnellknöpfe, Verläufe); davor **1.44.0** (versionCode 72: alle Farmen von Supernova, Blackhole, Thena, KittenSwap, Hybra, Pharaoh und Ramses von der Chain im Pool-Finder, Karte der Farmen im Reiter DEXe); davor **1.43.0** (versionCode 71: HyperCore-Bridge für USDC und alle mit einem ERC-20 verknüpften Token, USDC zwischen Spot- und Perps-Konto, Perps-Konto in der Wallet); davor **1.42.0** (versionCode 70: Permit2-Freigaben bei Uniswap V4 und Fables als Signatur in der Transaktion, Wallets mit EIP-7702-Code wie bisher per Transaktion); davor **1.41.0** (versionCode 69: Fables-Pools mit nativem ETH im Bot, beim Anlegen, in der Suche und im Pool-Finder, gebucht als WETH; Hydrex, Alien Base und Arrowfarm begründet weggelassen); davor **1.40.0** (versionCode 68: Alandale auf der Robinhood Chain im Bot, im Trader und im Pool-Finder, LUTE für die ganze Wallet vom Server von Alandale); davor **1.39.0** (versionCode 67: Supernova auf Ethereum mit NOVA in der Farm, Rewards auch über KyberSwap/Velora getauscht, USDT-Freigaben auf Ethereum); davor **1.38.0** (versionCode 66: Hybra auf HyperEVM mit Staken im Gauge, HYBR als rHYBR zu 80 % eingelöst, im Bot, im Trader und im Pool-Finder, Suche gestakter Positionen der Wallet); davor **1.37.0** (versionCode 65: KittenSwap auf HyperEVM mit KITTEN-Farm im Bot, im Trader und im Pool-Finder, Gebühren-APR auf HyperEVM ohne falschen Rückblick); davor **1.36.1** (versionCode 64: in der Web-App scrollt nur der Inhalt, Leiste und Streifen hinter der Uhr bleiben an ihrem Platz); davor **1.36.0** (versionCode 63: Nest auf HyperEVM im Bot, im Trader und im Pool-Finder, NEST für die ganze Wallet abgeholt); davor **1.35.0** (versionCode 62: Reiter-Leiste der Web-App bleibt unten, APR je Range für alle Pools, FABLES immer lesbar auch in der Web-App, eingebaute Logos); davor **1.34.0** (versionCode 61: Fables auf der Robinhood Chain im Bot, im Trader und im Pool-Finder); davor **1.33.0** (versionCode 60: CAKE-Farmen im Pool-Finder mit Volumen, Gebühren netto und „Zusammen“, Gebühren-APR ohne Wartezeit, Karte der Farmen im Reiter DEXe); davor **1.32.0** (versionCode 59: Portfolio-Trader mit „Geld aus“, Anzeige des für ihn zurückgelegten Geldes auf der Karte und in der Wallet, Warnung bei zu kleinem Budget, Parken ab 10 $ mit Grund); davor **1.31.0** (versionCode 58: CAKE-Farm von PancakeSwap auf BNB Chain im Bot, im Trader und im Pool-Finder mit APR je Range); davor **1.30.1** (versionCode 57: Zinsen auf freies Geld nur mit Zustimmung, eigene Vault-Anteile je Bot, freies Geld des Portfolio-Traders für alle Bots gesperrt, Karten zeigen Vault, Eingezahlt, Wert, APR und Zinsen); davor **1.30.0** (versionCode 56: Portfolio-Trader verzinst freies Geld im Vault, Bitcoin-Marktlage und Funding als Wissen, 37 Coins mit XRP; Verlauf des Gesamtguthabens, Meldungen und Ersatz-Logos); davor **1.29.0** (versionCode 55: Portfolio-Trader mit Anteilen nach Schwankung, Analyse je Coin mit Fibonacci, RSI, MACD, ADX und Bollinger, Zusatz-Werkzeuge im Rückblick); davor **1.28.1** (versionCode 54: hängende Transaktionen mit höherer Gebühr neu, Rebalance wartet im Durchlauf, Web-App hält während eines Rebalance den Bildschirm an und meldet Pausen durch iOS); davor **1.28.0** (versionCode 53: große Blöcke von selbst für Transaktionen über 3 Mio. Gas, im Bot und im Browser); davor **1.27.0** (versionCode 52: HYPE auf HyperCore in Wallet, Bridge und Swap, Schalter für große Blöcke, Gaslimit mit großen Blöcken); davor **1.26.2** (versionCode 51: HyperEVM-Transaktionen höchstens 3 Mio. Gas, Ramses-Positionen dort wieder abziehbar); davor **1.26.1** (versionCode 50: Karte des Portfolio-Traders gleich nach einem Kauf richtig, App-Test ganz grün); davor **1.26.0** (versionCode 49: Portfolio-Trader über alle Chains, Gruppen Krypto/Aktien im Pool-Finder, Hyperliquid im ETF-Reiter); davor **1.25.0** (versionCode 48: WalletConnect für Seiten außerhalb des Browsers der App, Positionssuche bei jedem Start,
Lern-Trader, HyperEVM); davor **1.24.2** (versionCode 47: „Schon geöffnet“ und Touch ID ohne
PRF in der Web-App, Solana-Wallet im Browser der Android-App); davor **1.24.1** (versionCode 46: Orca und Raydium im Reiter DEXe); davor **1.24.0** (versionCode 45: Mantle mit Fluxion); davor **1.23.0** (versionCode 44: Web-App sucht Updates von selbst, Positionssuche je DEX, Solana im Pool-Finder, X Layer
und Uniswap auf Ink mit den gewrappten xStocks); davor **1.22.0** (versionCode 43, Solana-Positionen); davor **1.21.1** (versionCode 42, CSS-Fix) bzw. **1.21.0** (versionCode 41) auf `main` (Abschnitt oben: Solana-Wallet, Tauschen über
Jupiter, Raydium und Relay, Bridge mit Solana, Ramses V3). Davor **1.20.0** (versionCode 40: ETF-Katalog aus der ganzen Liste,
alle Pools der ETF-Token mit DexScreener, Solana nur als Info), **1.19.0** (versionCode 39: Erhöhen, Verringern,
Abholen mit Zap, V4-Tausch auf der Robinhood Chain, Web-App für iPhone und iPad), **1.18.0** (versionCode 38, Abschnitt „1.18.0“ unten: Pool-Finder liest
alle Pools mit Gauge von der Chain, APR je Range wie auf aero.xyz erklärt, DEX up. auf der Robinhood Chain,
ETF-Reiter zeigt alle Token). Davor **1.17.0** (versionCode 37, Abschnitt „1.17.0“ unten: ETF-Reiter mit Pools und
APR, Krypto-Körbe, Europa, Fondsanbieter, Token-Auswahl im Swap, Tausch über einen Zwischen-Token), **1.16.1**
(versionCode 36, Abschnitt „Release 1.16.1“ unten: flüssiger, Leisten springen nicht zurück, pancake.xyz),
**1.16.0** (versionCode 35, Bots erklärt, Positions-Schutz, ETF-Reiter), 1.15.2
(versionCode 34, APR im Pool-Finder), 1.15.1 (versionCode 33, Dollarwerte im Swap), **1.15.0** (versionCode 32, Reiter
**Bots**), 1.14.1 (versionCode 31, Feinschliff), **1.14.0** (versionCode 30, Swap, DEXe und Pools), 1.13.0
(versionCode 29, Blackhole CLMM und Thena Integral), 1.12.0 (versionCode 28, Pharaoh V3), 1.11.2 (versionCode 27).
**Vor jedem Push auf main prüfen, ob main weitergelaufen ist** (`git merge-base --is-ancestor origin/main HEAD`).
Der Keystore lag nur im Scratchpad der Session; eine neue Session braucht ihn für ein Release erneut vom Nutzer.

**Parallele Sessions:** Der Branch `claude/great-hopper-co1nu8` (Swap-Reiter, Meta-Aggregator, Pool-Finder mit vier
Quellen) entstand parallel zu 1.13.0 und wurde nie released; der Nutzer meldete, dass das Gebaute fehlt. In 1.14.0 ist
er zusammengeführt. **Vor einem Release `git branch -r` prüfen:** `for b in $(git branch -r); do git rev-list --count
origin/main..$b; done` zeigt Branches mit Commits, die nicht auf main sind. Bekannt und **bewusst nicht** übernommen
(alte Zwischenstände, deren Inhalt später anders released wurde): `wip-mehrere-chains` (Basis 1.0.4),
`claude/hopeful-euler-lexxz8` (Basis 1.2.3, Positionssuche beim Start), `claude/lucid-hawking-861ivi` (Basis 1.6.0,
Anfragen für Relay), `claude/modest-hypatia-imx90o` (27 Commits einer alten, mit main nicht verwandten Historie bis
1.3.0, Stand 14.12.2026), `claude/busy-mayer-5ci8vi` (38 Commits einer alten, mit main nicht verwandten Historie bis
1.7.1, Stand 14.12.2026; frühere Übergaben nannten ihn „ohne eigene Commits“). `claude/great-hopper-co1nu8` ist ganz
in 1.14.0 enthalten, `claude/nice-bell-x1rnum` in 1.15.2, `claude/beautiful-gauss-uamb92` in 1.16.0,
`claude/gallant-euler-eeyr0k` in 1.16.1, `claude/sharp-lovelace-ipnhtz` in 1.17.0, `claude/ecstatic-gauss-jrb0n0` in
1.18.0. Ohne eigene Commits (Stand 16.12.2026): `claude/focused-archimedes-wvqhc0`, `claude/funny-mccarthy-8qznlp`.
`claude/laughing-lamport-dxvvam` hat 53 Commits, die nicht auf main sind: eine alte, mit main nicht verwandte
Historie bis 1.9.3 (angesehen am 16.12.2026 nachts), **bewusst nicht** übernommen. `claude/confident-gauss-qezdi3` ist
ganz in 1.19.0 enthalten. `claude/optimistic-mayer-9eitxy` (1.26.0 bis 1.28.1 und der WIP-Commit
f53bc14) ist ganz in 1.29.0 enthalten. `claude/sleepy-hypatia-raj8qc` (1.29.0, 1.30.0 und der WIP-Commit 673b18d) ist
ganz auf main, ebenso `claude/ecstatic-knuth-3r4wah` (1.30.1 und der WIP der CAKE-Farm), `claude/festive-ritchie-lr7bct` (1.31.0), `claude/eager-newton-159yqj` (1.32.0), `claude/funny-cerf-k015h3` (1.33.0, 1.34.0, WIP von 1.35.0), `claude/wizardly-maxwell-lyk1it` (Fables, in 1.34.0) und `claude/ecstatic-clarke-tgemht` (1.35.0 bis 1.38.0), `claude/sleepy-davinci-sfkgpw` (1.39.0, 1.40.0), `claude/tender-franklin-0um5ex` (1.41.0, 1.42.0 und der WIP von 1.43.0, released über `claude/bold-dirac-3hmh3t`), `claude/bold-dirac-3hmh3t` (1.43.0 bis 1.48.0), `claude/fervent-wright-o6okqu` (1.49.0 bis 1.51.0), `claude/laughing-clarke-f301g2` (1.52.0), dazu seit 1.53.0 wieder `claude/bold-dirac-3hmh3t` (13 Commits vom 19./20.12.2026, die nach 1.48.0 parallel entstanden) und `claude/magical-bell-4kg8ix` (1.53.0), `claude/laughing-franklin-p5mzi5` (1.54.0 bis 1.56.0, seine 4 Commits danach in 1.57.0), `claude/funny-darwin-aopvyd` (1.57.0 bis 1.62.0).

### Als Nächstes: vollständige Analyse aller ETFs, Körbe, Metalle, Rohstoffe und Pools (Auftrag nach 1.18.0, in 1.20.0 umgesetzt)

Umgesetzt in 1.20.0 (siehe dort): Punkt 1 (ganze Liste, Robinhood-Fabrik; Ondo/xStocks/Dinari/bStocks/Reality über
ihre Namen in der ganzen Liste statt über ihre Fabriken), Punkt 2 bis auf neue DEXe (DexScreener-Paare, V4 mit
Hook-Prüfung; die V4-Pools mit Hook-Rechten bleiben draußen), Punkt 3 nur die erste Stufe (Anzeige).

Wortlaut des Nutzers (16.12.2026 abends, kurz vor dem Limit der Session, **oberste Priorität**):
„Msci world alternativen bzw. allgemein für etfs finden und krypto Körbe, Edelmetalle wie Silber etc und Rohstoffe /
es muss das doch alles geben / Ich habe im Gefühl du prüfst das nicht komplett vollständig / Bitte komplett
analysieren / Bitte allgemein sicherstellen das alle Pools gefunden werden / Sonst auch Solana mit dazunehnen /
Wirklich ALLE ETF finden / Aber erstmal nur in die to do aufnehmen / Wir müssen jetzt anfangen das Update zu bauen
weil das Limit bald erreicht ist“.

Vorschlag für das Vorgehen (noch nicht begonnen):
1. **Vollständige Liste der Token** (ETFs, MSCI-World-Ersatz, Krypto-Körbe, Gold, Silber, Platin, Rohstoffe):
   - Nicht nur CoinGecko-Kategorien: die ganze Liste `coins/list?include_platform=true` (20.780 Coins am 16.12.2026)
     nach Namen und Tickern durchsuchen (ETF, UCITS, Index, Trust, Fund, Gold, Silver, Oil …), dazu DexScreener-Suche.
   - **Fabriken der Emittenten an der Chain lesen**, wie seit 1.18.0 bei Robinhood (Abschnitt 1.18.0): Ondo Global
     Markets, xStocks (Backed), bStocks, Dinari (dShares), Coinbase („…c“-Token auf Base), Reserve (alle Index-DTF-Folios
     über ihre Factory), Index Coop, SoSoValue SSI, Alongside.
   - Silber/Rohstoffe gezielt: SLV, SLVon, KAG (Kinesis Silver), weitere Silber-Token, Öl (USO), Uran, Kupfer,
     Agrar-ETFs; Krypto-Körbe auch Bitwise und andere Index-Token.
2. **Alle Pools finden** (Stand: siehe „Pool-Finder gegen DexScreener“ im Abschnitt 1.18.0):
   - DexScreener `token-pairs/v1/{chain}/{address}` für jeden Katalog-Token als weitere Quelle (liefert alle Paare,
     `tokens/v1` nur eines; ohne Gebührenstufe, die an der Chain lesen).
   - **Uniswap V4 mit Hooks:** größte fehlende Metall-Pools (PAXG/XAUt 2,2 Mio. $ Ethereum, DGLD/USDC 1,77 Mio. $
     Ethereum und 856 Tsd. $ Base, GLD/USDG 349 Tsd. $ Robinhood). Hook-Adresse über die Initialize-Logs des
     PoolManagers (publicnode verlangt für Archiv-Logs einen Token; anderes RPC nötig), dann `hookProblem` prüfen.
   - **Ramses V3 auf der Robinhood Chain** (GLD/USDG 125 Tsd. $) als neuer DEX; kleine PancakeSwap-Pools auf BSC
     (XAUt/USDT 52 Tsd. $, XAUt/WBNB 47 Tsd. $) und PAXG/USDT 80 Tsd. $ (Uniswap V3 Ethereum) fehlten.
   - Arc: Die Chain-Quelle konnte Arc in der Sandbox nicht lesen (RPC nicht freigegeben).
3. **Solana:** Die App ist reines EVM (ethers, secp256k1). Solana bräuchte ed25519-Schlüssel (m/44'/501'), RPC,
   SPL-Token, Jupiter zum Tauschen und Orca/Raydium/Meteora für Positionen. Dort handeln vor allem xStocks (auch die
   Europa-ETFs und VTx). Vorschlag in Stufen: erst nur anzeigen (Liquidität auf Solana im ETF-Reiter, nur lesen),
   dann Wallet, dann Tausch über Jupiter, zuletzt Positionen. Vorher mit dem Nutzer klären.

Danach die Punkte aus „1.17.0 → Als Nächstes“ (Position erhöhen/verringern/Claim, Token-Liste neu erzeugen, Layout
des Reiters Pools, Prüfung am Handy).

### 1.18.0 (released 16.12.2026 nachts, Branch `claude/ecstatic-gauss-jrb0n0`)

Aufträge des Nutzers (mit Keystore und einem Screenshot von aero.xyz):
- „Ich habe im Gefühl das nicht alle Pools angezeigt werden / Wenn ich zb auf aero.xyz gehe sehe ich Pools mit viel
  mehr apr / Die apr scheinen auch alle nicht wirklich zu stimmen“.
- „Es sind keine neuen etf dazu gekommen / Es muss doch mehr tokenisierte etf geben und für Europa gibt es gar nix?“
- „Bitte auch die DEX x33up von Robin hood hinzufügen“ (gemeint: **up.**, up33.io, auf der Robinhood Chain).
- „Nochmal alles auf den Prüfstand / Das mit den etf ist mir sehr wichtig! Auch die Edelmetal Pools sind nicht
  vollständig“.

Ursachen:
- **DefiLlama** führt Aero-Pools erst ab 10 Tsd. $ TVL (von etwa 1.300 Pools mit Gauge nur 287) und up. gar nicht.
- **aero.xyz** teilt die Rewards eines Jahres durch den Wert der gestakten Liquidität in **einer** Tick-Spanne um den
  Preis: Das bekommt nur eine Position genau so eng, solange der Preis darin bleibt. DefiLlama teilt durch den ganzen
  TVL. Beides ist nicht, was eine Position mit ±1,5 % bekommt.
- **ETF-Reiter:** Der Chip „Handelbar“ war vorgewählt und blendete alle Token ohne 10 Tsd. $ Liquidität aus; die
  Gruppe Europa war deshalb leer. Fonds-Token der Robinhood Chain fehlten, die CoinGecko noch nicht führt.

Inhalt:
- **Quelle „Chain“ im Pool-Finder** (`src/gauge-pools.ts`, `src/app/chain-pools.ts`, `PoolSource` `chain`):
  - `scanGaugePools` liest alle Pools mit Gauge von Aero (Base, Arbitrum, Ethereum, OP Mainnet, Ink, Robinhood Chain,
    Arc) und up. (Robinhood Chain) über Multicall3 (`readMany`, Bündel zu 400, bei Fehlern halbiert bis 25).
  - Rewards: Aero über die Tapes (`gauge.gaugeFactory()` → `clGaugeTape()`, `observe(gauge, …)`), up. über
    `rewardRate()`/`periodFinish()`. Gebühren des letzten Tages aus dem Pool-Tape (`clPoolTape()`); das Volumen dort
    zählt beide Seiten eines Tauschs (halbiert).
  - Preise aus den Pools selbst, ausgehend von den Stablecoins der Chain (`priceTokens`, `MIN_PRICE_DEPTH_USD` 500,
    `PRICE_ROUNDS` 6); Stablecoins für Ink ergänzt (`prices.ts`). Der AERO-Preis von Base gilt auf den anderen Chains.
  - `ChainPools` liest Base zuerst; im Test (gesetztes `contracts.rewardToken`) nur Chains mit eigener RPC,
    `stablesBySymbol`, ohne up.
  - Live am 16.12.2026: 315 Pools in gut 8 s, etwa 95 Anfragen beim ersten Lesen, danach knapp 60 (Arc fehlte, RPC in
    der Sandbox gesperrt).
  - `mergePools`: Aero-Pools von DefiLlama über das Tick-Spacing zugeordnet (`matchLlama`), die Chain ergänzt
    `tickSpacing`, `address` und `gauge`. „Zum Pool“ nimmt dann die Adresse direkt (kein poolsEnriched mehr nötig).
- **APR je Range** (`rangeApr`, `RANGE_APR_USD` 1.000 $, `GAUGE_RANGES` ±0,5/1,5/3,5/10 %): neue Position neben der
  Liquidität derselben Breite (`gaugePoolNumbers`, `liquidityUsd(percent)` → gestakt und aktiv), gestaked (Rewards)
  und ohne Staken (Gebühren abzüglich `unstakedFee`). Tabelle `.range-aprs` an der Pool-Karte mit dem Wert, den
  aero.xyz zeigt; „Im Bot anlegen“ zeigt die erwartete APR (`p.create-apr`).
- **DEX up.** (`DEXES.up`, `UP_ADAPTER`, `classicGauges`, `ClassicGaugeReader` in `apr.ts`, `CLASSIC_GAUGE_ABI`,
  `SLIPSTREAM_QUOTER_ABI`): Kopie des ersten Aerodrome Slipstream auf der Robinhood Chain. Verträge über die Nonces des
  Deployers gefunden und an der Chain geprüft: Position-Manager `0x07F4…EdCEf`, SwapRouter `0xC062…B9415`, QuoterV2
  `0x0398…325B49`, Factory `0x1ac9…B7F3` (Tick-Spacings 1, 10, 50, 60, 100, 200, 2000), Voter `0x7F74…32a7`,
  Gauge-Factory `0x6Bdf…8863`, UP `0x57C0…B4F1`, `unstakedFee` 10 %. Gauges zahlen UP mit `rewardRate`, **ohne
  Mindest-Stakezeit** (`penaltyWindow` gibt undefined), `earned(account, tokenId)`. Browser mit Wallet für up33.io
  (auch www., app., up33.xyz), GeckoTerminal-DEX `up-v3`, Rechner-Bot `DEX=up`. **Nicht an einer echten Position und
  nicht auf einem Fork geprüft** (ein Fork der Robinhood Chain scheiterte bei Aero an den Arbitrum-Systemverträgen,
  siehe 1.10.0; für up. nicht versucht). Geprüft: Unit-Tests des Adapters, Lesen aller up.-Pools live (Chain-Quelle).
- **ETF-Reiter** (`rwa-ui.ts`): Standard `tradableOnly: false`; Karte ohne Pool mit `.etf-untraded` („Noch kein
  DEX-Pool … Ausgabe und Handel über <Emittent>“), Zählzeile „n Token · m handelbar“ bzw. „· k ohne Liquidität
  ausgeblendet“.
- **Katalog** (`scripts/rwa-katalog.mjs`): liest die Fabrik von Robinhood an der Chain
  (`0x4783c67b63de2b358ac5951a7d41f47a38f3c046`, Ereignis `0xd9b0c6a1…76d6` mit Adresse, Name, Symbol; `eth_getLogs`
  mit Adresse in Schritten von 10 Mio. Blöcken; 224 Token, davon 24 Fonds). Neue Fonds bekommen die Id
  `robinhood-chain-<symbol>` und `RwaToken.fromChain` (Karte verlinkt den Explorer). JEPQ/JEPI zählen als USA.
  **Der Katalog selbst ist in 1.18.0 nicht neu erzeugt:** CoinGecko antwortete aus der Sandbox fast nur mit 429
  (zwei Läufe über zusammen mehr als 30 min blieben bei den Kategorien der Emittenten hängen). `src/rwa-data.ts` ist
  der Stand von 1.17.0 (437 Token). Die neuen Fonds der Robinhood Chain kommen erst mit dem nächsten Lauf (laut
  DexScreener haben sie am 16.12.2026 alle noch keinen Pool). **Abhilfe:** ein kostenloser Demo-Schlüssel von
  CoinGecko (Header `x-cg-demo-api-key`, etwa 30 Abfragen je Minute, gleiche URL api.coingecko.com) als Network Secret
  der Umgebung über `request_credential`; der Proxy setzt ihn ein, am Skript ändert sich nichts. CoinMarketCap wäre
  nicht besser: Seine API geht nur mit Schlüssel, und das Skript müsste neu geschrieben werden (Frage des Nutzers
  „Ist coinmarketcap besser?“).

**Recherche (16.12.2026, nur lesen):**
- **Europa:** In CoinGeckos ganzer Liste gibt es nur sechs xStocks-Token auf Europa (DAXx, EWQx, EWGx, EWUx, FEZx,
  VGKx) und neun UCITS-Token von Backed; keiner hat DEX-Liquidität auf den Chains der App. Auf der Robinhood Chain gibt
  es keinen europäischen ETF.
- **Fonds-Token der Robinhood Chain** (Fabrik): WEEK, NASA, SOXX, SPMO, XLK, EWY, RVI, USO, SLV, QQQ, SGOV, SPY, DRAM,
  SMH, SHY, GLD, EWT, SCHD, JEPQ, VTI, INDA, BND, GDX, TTEQ. Davon fehlten im Katalog NASA (Tema Space Innovators),
  DRAM (Roundhill Memory), JEPQ (JPMorgan Nasdaq Equity Premium Income), BND (Vanguard Total Bond Market), RVI
  (Robinhood Ventures Fund I) und WEEK (Roundhill Weekly T-Bill).
- **Pool-Finder live nachgestellt** (alle Quellen wie in der App): DefiLlama 15.121 Einträge (12.606 behalten) →
  2.585 Pools, KyberSwap 373, Merkl 24, GeckoTerminal 40, Chain 315, Top-Pools des ETF-Katalogs 45; zusammen 2.920
  Pools, davon 60 mit Gold- oder Silber-Token (auch GLD/USDG auf up. und PAXG/USDC auf Aero Ethereum, die nur über die
  Chain kommen).
- **Pool-Finder gegen DexScreener** (Metall-Token): Es fehlten vor allem kleine Pools (PAXG/USDT 80 Tsd. $ Uniswap V3
  Ethereum; XAUt/USDT 52 Tsd. $ und XAUt/WBNB 47 Tsd. $ PancakeSwap BSC; XGLD/XAUt 290 Tsd. $ mit wenig Volumen),
  Uniswap-V4-Pools mit Hook (siehe „Als Nächstes“) und DEXe, die der Bot nicht kann (Curve, Uniswap V2, Ramses V3
  auf der Robinhood Chain, Metric, Supernova, Velodrome auf Ink: XAUt0/USD₮0 21 Tsd. $).
- Die Skripte dazu liegen nur im Scratchpad dieser Session (`research/tmp-research-scripts/`), nicht im Repo.

**Tests für 1.18.0:**
- `npm test` (259; neu `test/gauge-pools.test.ts` mit 8 Tests, up. in `dex-adapter.test.ts`) und `tsc`.
- `npm run test:app`: 120 ✔, „5524 in 794 Multicall3-Anfragen, 370 einzeln“ (mehr als in 1.17.0: die Chain-Quelle
  des Pool-Finders liest die Gauge-Pools mit). Neu geprüft: Quelle „Chain“ (7 Pools,
  AERO/USDC nur aus der Chain, Tabelle „APR je Range“ mit 4 fallenden Werten, „aero.xyz zeigt“), „Zum Pool“ direkt über
  die Adresse aus der Chain, 11 DEX-Kacheln und 12 Browser-Seiten (mit up.), ETF-Reiter zeigt VTx ohne Chip, „Nur
  handelbare“ blendet aus, Europa mit Hinweis `.etf-untraded` (Screenshot `13h-etf-europa`).
- `npm run e2e` (Aero A–I, S, T, L, X): 48 ✔ (der Rebalancer hat nur Zweige für `classicGauges` bekommen).
- `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert, Zertifikat geprüft.
- Nicht erneut: `e2e:uniswap`, `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4`, Forks. Nicht am Gerät geprüft.

**Umgebung:** Persönliche Umgebung „Trading-bot-“ (`env_01HpbdDU33BWccBuRtRC5nJt`). In dieser Session auf Wunsch
des Nutzers ergänzt: robinhoodchain.blockscout.com (antwortete nicht brauchbar), api.dexscreener.com,
earn-service.kyberswap.com, api.merkl.xyz. Erlaubt sind damit (Stand 16.12.2026 nachts, laut `get_environment`)
außer Paket-Registries und GitHub: dl.google.com, yields.llama.fi, api.geckoterminal.com, api.coingecko.com,
api.dexscreener.com, earn-service.kyberswap.com, api.merkl.xyz, robinhoodchain.blockscout.com und die RPCs
mainnet.base.org, ethereum-rpc.publicnode.com, bsc-rpc.publicnode.com, polygon-bor-rpc.publicnode.com,
api.avax.network, arb1.arbitrum.io, mainnet.optimism.io, mainnet.unichain.org, rpc.mainnet.chain.robinhood.com,
rpc-gel.inkonchain.com. **Nicht** darin (anders als die Übergabe zu 1.17.0 schrieb): pancake.xyz, icons.llamao.fi,
aggregator-api.kyberswap.com, api.paraswap.io, api.gopluslabs.io, der RPC von Arc. **Setup-Skript:** Zu Beginn war
keins gespeichert (`has_setup_script` false, `/opt/conan-tools` fehlte; die Werkzeuge kamen von Hand, etwa 5 min). Am
Ende der Session (nach dem Release) hat der Nutzer ein Skript gespeichert, das nur die Werkzeuge nach
`/opt/conan-tools` legt (Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6, `maven-mirror.gradle`, `xlint.gradle`).
Noch nicht in einer neuen Session bestätigt: erst `ls /opt/conan-tools` prüfen. `npm ci`, `android/local.properties`
(`sdk.dir=/opt/conan-tools/android-sdk`) und `PATH=/opt/conan-tools/tools:$PATH SOLC=/opt/conan-tools/tools/solc-0.7.6
bash e2e/vorbereiten.sh` macht das Skript nicht, die laufen von Hand.

### 1.17.0 (released 16.12.2026 abends, Branch `claude/sharp-lovelace-ipnhtz`)

Als Nächstes (Reihenfolge nach Wunsch des Nutzers):
1. **Position erhöhen, verringern und Claim** (Auftrag unten unter „Weitere Aufträge“, Entwurf siehe dort): eigenes
   Release. Im Rebalancer gibt es dafür schon die Bausteine: Compound mit Budget (`beginCompound`), Auflösen mit Tausch
   in einen Token (`stepExitSwap`), `recordPayout`, `claimCall` (Pharaoh), `unfarm` mit `keep` (Algebra).
2. Token-Liste neu erzeugen mit den Kategorien für verpackte und gebrückte Token (Punkt 2 unten); der Lauf am
   16.12. hing an CoinGeckos 429.
3. Reiter Pools: das kompaktere gemeinsame Layout für Pools/Vaults/ETF (Suche und Filter-Knopf, eine
   Kategorie-Leiste, entfernbare Filter-Chips), zu Beginn der Session geplant und noch nicht gebaut.
4. Am Handy prüfen (nur der Nutzer): ETF-Karten mit „Pools mit Ertrag“ und „Im Bot anlegen“, Token-Auswahl im Swap,
   ein Tausch ETH → NVDA auf der Robinhood Chain (zwei Transaktionen).

Inhalt (Einzelheiten unten unter „Weitere Aufträge“):
- **ETF-Katalog neu** (`scripts/rwa-katalog.mjs` → `src/rwa-data.ts`, 437 Token, 59 ab 10 Tsd. $ Liquidität):
  - Arten `europe` und `index` (Gruppen Europa, auch UCITS über `RwaToken.ucits`, und Krypto-Körbe).
  - Neue Emittenten `reserve`, `indexcoop`, `alongside`, `sosovalue`, `coinbase` (Aktien-Token „…c“ auf Base).
  - `RwaToken.provider` (Fondsanbieter, 342 Token), `formerly` (ARKB → TBIT), `basket` (11 Körbe aus den Verträgen:
    `totalAssets()` der Reserve-Folios, `getComponents()`/`getTotalComponentRealUnits()` der Index-Coop-Sets; Kurse
    über DexScreener, Nachkommastellen aus dem Vertrag).
  - Liquidität über **DexScreener** (`scripts/dexscreener.mjs`; GeckoTerminal ließ aus der Sandbox nur 2–3 Abfragen
    pro Minute durch). CoinGecko drosselt stark: `cached()` versucht 12-mal im Minutenabstand.
- **ETF-Reiter** (`src/app/rwa-ui.ts`): Karte mit „Pools mit Ertrag“ (`earningPools` in `pools.ts`, Daten über
  `PoolFinder.poolsWith`), „Im Bot anlegen“, „Zum Pool“, Korb-Zeile, Anbieter; Chips „Mit Ertrag“ und „Krypto-Körbe“,
  Sortierung APR, Auswahl „Fonds“. Pool-Finder-Gruppe „Krypto-Körbe“ (`PoolCategory` `index`).
- **Swap:** Token-Liste (`scripts/token-liste.mjs` → `src/token-list-data.ts`, 727 Token auf 11 Chains, davon 117
  auf der Robinhood Chain), Auswahl mit Suche (`tokenPicker`, Knopf „Ziel-Token wählen“), Weg über einen
  Zwischen-Token (`bestTwoStep`, Hubs aus `PriceOracle.stableAddresses`), Wallet zeigt Token der Liste
  (`LIST_LOOK_MS`, `remember`), Logos der Liste in `tokenAvatar`.
- README (ETF-Abschnitt, Tauschen, „Für Entwickler“) aktualisiert.

**Tests für 1.17.0 (alle grün):**
- `npm test` (249) und `tsc`.
- `npm run e2e:uniswap-v4` (V1–V6, neu in V5 „ETH → USDC → TKN in zwei Schritten“).
- `npm run test:app`: 120 ✔, „6314 in 780 Multicall3-Anfragen, 374 einzeln“ (mehr als vorher: das Wallet liest alle
  15 min die Guthaben der Token-Liste). Neu geprüft: Token-Auswahl im Swap (`18b-token-auswahl`), Pools mit Ertrag
  bei PAXG und Chip „Mit Ertrag“ (`13f-etf-ertrag`), Europa, Krypto-Körbe (`13g-etf-koerbe`), Fonds iShares, Suche
  „arkb“ → TBIT. Stolperstein: Überschriften mit `text-transform: uppercase` liefert `innerText` in Großbuchstaben;
  `getByLabel('Zu')` passt auch auf „…zum…“ (deshalb heißt der Knopf „Ziel-Token wählen“).
- `assembleRelease`/`lintRelease`: 0 Lint-Hinweise. Signiert, Zertifikat geprüft. Java unverändert (kein
  `-Xlint`-Lauf nötig). Die Pool-Zeile der ETF-Karte wurde nach dem App-Test nur im CSS geändert (geprüft mit
  `preview-css.mjs 13f-etf-ertrag`).
- Nicht erneut: `npm run e2e` (Aero), `e2e:uniswap`, `e2e:pancake`, `e2e:sushi` (Rebalancer unverändert). Nicht am
  Gerät geprüft.

**Token-Liste neu erzeugen**, wenn CoinGecko wieder antwortet: Sie bekommt zusätzlich die Kategorien
   `wrapped-tokens`, `bridged-weth`, `bridged-wbtc`, `bridged-usdc`, `bridged-usdt`, `bridged-dai` (WETH, WBTC, cbBTC,
   gebrückte Stablecoins fehlten, weil CoinGeckos Rangliste sie auslässt; in der Auswahl stehen sie bisher über
   `knownTokens`). Aufruf: `NODE_USE_ENV_PROXY=1 node scripts/token-liste.mjs <cache-ordner>`; der Lauf am 16.12.
   scheiterte an CoinGeckos 429 bei `bridged-usdc`. Nachkommastellen sind meist unbekannt (-1), die App liest sie.

**Frage des Nutzers** (mit Foto seines Broker-Depots; Beträge privat): „Ist der ai etf und die anderen 21shares etf
etc implementiert?“ Ergebnis der Suche im Katalog und in CoinGeckos Liste (16.12.2026):
- Den **iShares AI Infrastructure UCITS** gibt es nicht als Token. Im Katalog (Gruppe Branchen) stehen ähnliche: die
  Reserve-Körbe BUILDOUT (AI Infrastructure DTF, BNB Chain, rund 150 Tsd. $ Liquidität: AMD, NVDA, INTC, AMAT, GLW, BE),
  POWER, PHOTON, NEOCLOUD, ROBOTS; ohne Liquidität AIQ (Global X, Ondo/Anchored), ARTYB (iShares Future AI & Tech,
  bStocks), rAIPO (Defiance AI & Power Infrastructure), DTCRon, BOTZ; Halbleiter SOXX (Robinhood, etwa 14 Tsd. $).
- **Quantum Computing:** Einen VanEck-Quantum-ETF gibt es nicht als Token; Defiance Quantum (QTUMon, aQTUM) ohne
  Liquidität. Die Aktie Quantum Computing Inc. (QUBT) gibt es auf der Robinhood Chain (in der Token-Liste des Swaps).
- **MSCI World:** weiterhin kein handelbarer Token (siehe unten).
- **21Shares:** On-chain nur TBIT (früher ARKB, von Dinari, ohne DEX-Liquidität). Weitere 21Shares-ETFs oder -ETPs
  führt CoinGecko auf den Chains der App nicht.

### Als Nächstes: Index-Token und ETFs mit APR (geplant als 1.17.0)

Aufträge des Nutzers (16.12.2026, nach dem App-Test von 1.16.0):
- Krypto-Baskets recherchieren: Index-Token, die XRP, SOL, BTC und HYPE enthalten; gegebenenfalls in den ETF-Reiter.
- „Am besten index token und etf wie msci world wo es apr gibt. Zum Beispiel als pair mit USDc oder einem anderen
  stable“.
- Rückfragen, schon beantwortet:
  - Ein MSCI-World-Token ist nicht eingebaut: Es gibt keinen handelbaren (siehe „Recherche-Ergebnis ETFs“ unter 1.16.0;
    `URTHon` führt CoinGecko gar nicht, die Gruppe „Welt“ hat nur MSCI EAFE und VTx mit unter 400 $ Liquidität).
  - „Was ist SPY?“: S&P-500-ETF von State Street; der Token von Robinhood auf der Robinhood Chain ist der nächste
    Ersatz für den MSCI World (gut 70 % USA) mit echtem Handel und APR.
- Mit einem Screenshot eines Broker-Depots (Beträge privat, nicht ins Repo): „Suche andere etfs wie auf dem Bild ob es
  die zu kaufen gibt und Pools mit apr“; danach „Versuche Ishares etf und alle anderen namhaften Anbieter als v3 Pool
  mit apr und als Token zu finden“ (Ergebnis unten unter „Fonds-Token großer Anbieter“).
- Mit einem Foto des ETF-Finders (Gruppe USA, Chip „Handelbar“, Auswahl der Emittenten oben rechts):
  - „Die ganze Aufteilung muss besser werden im Reiter Pools“.
  - „Bei etf oben rechts sehe ich gar keine 21shares etf“.
  - „Was ist mit Europa etf?“
  - „Ist das bereits wirklich alles?“
  - Die Session damals sollte diese Fragen in die Übergabe schreiben. Sie endete vorher; ihr Code für 1.17.0
    (Katalog-Skript für Index-Token) wurde nie gepusht und ist verloren.
- Danach, mit dem Keystore: „Weiter bitte alle etfs aufnehmen und den Bereich Pools komplett umbauen und optimieren“.

**Weitere Aufträge (16.12.2026 abends, Session auf `claude/sharp-lovelace-ipnhtz`):**
- „Im Bereich Swap sind bei Robin hood chain nur eth und usdg … Die bekannten Token sollten alle hinterlegt sein / Nvda,
  aapl, hook etc etc“ (gemeint HOOD). Umsetzung (Stand des Branches):
  - `scripts/token-liste.mjs` → `src/token-list-data.ts`: je Chain die 500 größten Coins, Dollar- und Euro-Stablecoins,
    Aktien-, Fonds- und Metall-Token der Emittenten (CoinGecko-Kategorien, nur deren Adressen), behalten ab Liquidität
    (GeckoTerminal; auf Chains ohne Aggregator nur Pools von Aero/Uniswap). `src/token-list.ts` (`listedTokens`,
    `listedToken`, `searchListed`).
  - Swap: Knopf über der Pille „Du bekommst“ öffnet `tokenPicker` (Suche, Abschnitte, Logos, Liquidität); das `select`
    „Zu“ bleibt für den Wert (App-Test). `openPicker`: Schließen zeichnet die Seite nicht neu.
  - Trader: `bestTwoStep` (über WETH oder einen Stablecoin, ETH → USDG → NVDA), immer ohne Aggregator (Robinhood), sonst
    nur als Ausweg; `SwapPlan.next`, `swapInPool`, `quoteLeg`. Zwei Transaktionen; der zweite Schritt geht nur raus, wenn
    er das Minimum noch bringt (sonst bleibt der Zwischen-Token im Wallet, mit Meldung).
  - Wallet: Guthaben aller Token der Liste alle 15 min (`LIST_LOOK_MS`), dazwischen nur die gehaltenen; nach einem Tausch
    `wallet.remember`. Logos: Aktien/Fonds der Liste zeigen das CoinGecko-Logo zuerst (`tokenAvatar`).
- „Arkb heißt jetzt TBIT“: stimmt (21Shares, seit 15.12.2026 „21Shares Bitcoin ETF“, Ticker TBIT; ARK ist raus).
  Katalog: `RENAMED` im Skript, `RwaToken.formerly`.
- Mit Foto einer gestakten Aero-Position auf der Robinhood Chain: „Man muss die Position auch erhöhen und reduzieren
  können. Entweder als ein Token oder beide Token“, dann „Nicht nur compound sondern auch claim“. Noch offen (nach den
  ETFs): Rebalancer-Abläufe für Erhöhen (Wallet-Beträge, ein Token wird ins Verhältnis getauscht; gestaked: entstaken →
  increase → staken, Mindest-Stakezeit), Verringern (Anteil, beide Token oder in einen getauscht) und Claim (Rewards
  bzw. Gebühren ins Wallet, ohne Compound); Knöpfe an der Positionskarte.
- „Am wichtigsten sind mir wirklich die korrekte Abbildung von den etfs!!!! Pool mit apr, single sided staking, und das
  erwerben eines etf token. Krypto baskets fehlen noch komplett wie es scheint“. Umsetzung: ETF-Karte mit „Pools mit
  Ertrag“ (`earningPools` in `pools.ts`: Bot-fähig, ab 10 Tsd. $ TVL, ohne Gambles, APR wie `comparableApy`) und „Im
  Bot anlegen“, Chips „Mit Ertrag“ und „Krypto-Körbe“, Sortierung APR, Filter „Fonds“ (Anbieter), Korb-Zeile,
  Gruppen Europa (auch UCITS) und Krypto-Körbe, Pool-Finder-Gruppe „Krypto-Körbe“ (`PoolCategory` `index`).
  - **Einseitig:** Laut DefiLlama (16.12.2026) gibt es für ETF- und Gold-Token kein einseitiges Staking mit Zins: Aave,
    Morpho (auch QQQ und SPY auf der Robinhood Chain), Fluid, Lista, Compound und Frankencoin nehmen sie nur als
    Sicherheit (0 % APY). Einseitig einzahlen geht über „Im Bot anlegen“ nur mit dem ETF-Token (die App tauscht den
    passenden Teil).

**Recherche** (nur lesen: on-chain über die RPCs der Umgebung, CoinGecko, GeckoTerminal, DefiLlama-Snapshot):
- **Krypto-Index-Token:** Reserve „Index DTFs“ halten den Korb im Vertrag (Folio, `totalAssets()` → Token und Mengen).
  - **LCAP** (CF Large Cap Index), Base `0x4da9a0f397db1397902070f93a4d6ddbc0e0e6e8`, auch auf Ink:
    - Korb: BTC, ETH, XRP, ADA, SOL, DOGE, HYPE (auf Base als cbBTC, WETH, cbXRP, cbADA, SOL, cbDOGE, HYPE).
      Kurs ≈ 3,75 $.
    - Pools: LCAP/eUSD auf Curve (306 Tsd. $, 14,5 %, vor allem Rewards; Curve kann der Bot nicht), LCAP/USDC im
      alten Aerodrome (145 Tsd. $, 0 %), LCAP/WETH Aero CL200 (23 Tsd. $, 13,5 %).
  - **CMC20** (CoinMarketCap 20), BSC `0x2f8a339b5889ffac4c5a956787cda593b3c36867`:
    - Korb: 16 Token (BTCB, ETH, BNB, XRP, SOL, TRX, DOGE, ADA, HYPE, LINK, XLM, BCH, UNI, AVAX, ZEC, LTC).
      Kurs ≈ 88,6 $.
    - **CMC20/USDT 0,05 % PancakeSwap V3** (`0xb4bd7ec1df39806df478d0ce540580a118671eea`): 469 Tsd. $, Volumen um
      485 Tsd. $ am Tag (≈ 12 % für LPs). Den Pool kann der Bot verwalten.
    - Kopie auf Base (`0xa0a8481fc246cd12f75227abb96220ff5360fad3`): CMC20/WETH Uniswap V3, 334 Tsd. $, 3–5 %.
  - BGCI (Base) und DFX (Ethereum) von Reserve halten gerade nur USDC. DPI, MVI, BED, AMKT und DCI haben kaum
    Liquidität.
  - **Körbe aus tokenisierten Aktien** (auch Reserve-Folios):
    - MAG7 auf Base `0xcef8db49e456f872e288e1c042f916e9ced7c781`: Tesla, Apple, Alphabet, Meta, Nvidia, Amazon,
      Microsoft (als „…c“-Token).
    - KI-Körbe auf BSC: BUILDOUT `0xd7ce7a841310982acd976d1a6fe7bb6063c5689d` (20 Ondo-Aktien), dazu POWER, PHOTON,
      ROBOTS, NEOCLOUD.
  - MAG7.ssi (SoSoValue, Base) und zMAG7 sind keine Folios (`totalAssets` revertiert).
- **ETF- und Rohstoff-Token mit Stablecoin-Paar und APR** (DefiLlama-Snapshot 16.12.2026):

  | Pool | Chain, DEX | TVL | APR |
  |---|---|---|---|
  | SPY/USDG CL10 | Robinhood Chain, Aero | 643 Tsd. $ | 78 % (fast nur AERO) |
  | SPY/USDG 0,05 % und 0,01 % | Robinhood Chain, Uniswap V4 | 679 und 211 Tsd. $ | 8 und 10 % |
  | QQQ/USDG 0,05 % | Robinhood Chain, Uniswap V3 | 1,1 Mio. $ | 5,9 % |
  | GLD/USDG 0,3 % | Robinhood Chain, Uniswap V3 | 1,5 Mio. $ | 13 % |
  | USO/USDG 0,3 % | Robinhood Chain, Uniswap V3 | 1,1 Mio. $ | 30 % |
  | PAXG/USDC CL10 | Base, Aero | 888 Tsd. $ | 8 % |
  | PAXG/USDC 0,05 % | Base, PancakeSwap V3 | 916 Tsd. $ | 13,8 % (mit CAKE; die holt der Bot nicht) |
  | XAUt/USDT 0,3 % | Ethereum, Uniswap V3 | 1,3 Mio. $ | 6,9 % |
  | XAUt/USDT CL10 | Ethereum, Aero | 338 Tsd. $ | 21 % (AERO) |
  | QQQB/USDC 0,3 % | BSC, Uniswap V3 | 211 Tsd. $ | 10,3 % |

- **Fonds-Token großer Anbieter** (GeckoTerminal `tokens/multi` mit `include=top_pools` für 461 Fonds-Token aus den
  CoinGecko-Kategorien, dazu DefiLlama; Stand 16.12.2026). APR = Gebühren der letzten 24 h (Volumen × Gebühr / TVL),
  schwankt stark. Alle Pools der Tabelle kann der Bot verwalten (PancakeSwap V3 und Uniswap V3 auf BSC, Uniswap V3 auf
  Ethereum, Uniswap V3/V4 und Aero auf der Robinhood Chain):

  | Anbieter | Token (Chain, Herausgeber) | Stablecoin-Pool | TVL | APR |
  |---|---|---|---|---|
  | iShares | FXIon China Large-Cap (BSC, Ondo) | FXIon/USDT 0,25 % PancakeSwap | 371 Tsd. $ | 465 % (DefiLlama an kleineren Pools 136–288 %) |
  | iShares | EWYB MSCI South Korea (BSC, bStocks) | EWYB/USDT 0,25 % PancakeSwap | 430 Tsd. $ | 128 % |
  | iShares | EWJB MSCI Japan (BSC, bStocks) | EWJB/USDT 0,25 % PancakeSwap | 304 Tsd. $ | 93 % |
  | iShares | EWTB MSCI Taiwan (BSC, bStocks) | EWTB/USDT 0,25 % PancakeSwap | 192 Tsd. $ | 46 % |
  | iShares | SLV Silber (Robinhood) | SLV/USDG 0,3 % Uniswap V3 | 163 Tsd. $ | 67 % (Ø 30 T 47 %) |
  | iShares | SGOV Anleihen 0–3 Monate (Robinhood) | SGOV/USDG 0,3 % Uniswap V3 | 232 Tsd. $ | 2 % |
  | iShares | SLVon Silber (Ethereum, Ondo) | SLVon/USDC 1 % Uniswap V3 | 332 Tsd. $ | 2–4 % |
  | SPDR | SPY S&P 500 (Robinhood) | SPY/USDG Aero CL, dynamische Gebühr | 643 Tsd. $ | 78 % (AERO, gestaked) |
  | SPDR | SPY (Robinhood) | SPY/USDG 0,05 % Uniswap V4 | 679 Tsd. $ | 8 % |
  | SPDR | GLD Gold (Robinhood) | GLD/USDG 0,3 % Uniswap V3 | 1,49 Mio. $ | 13–17 % |
  | SPDR | SPYB (BSC, bStocks) | SPYB/USDT 0,01 % PancakeSwap | 150 Tsd. $ | 3 % |
  | Invesco | QQQB Nasdaq 100 (BSC, bStocks) | QQQB/USDT 0,05 % PancakeSwap | 767 Tsd. $ | 38 % |
  | Invesco | QQQB (BSC, bStocks) | QQQB/USDC 0,3 % Uniswap V3 | 211 Tsd. $ | 10 % |
  | Invesco | QQQ (Robinhood) | QQQ/USDG 0,05 % Uniswap V3 | 1,08 Mio. $ | 6 % |
  | USCF | USO Öl (Robinhood) | USO/USDG 0,3 % Uniswap V3 | 1,1 Mio. $ | 28–30 % |
  | T. Rowe Price | TTEQ Technologie (Robinhood) | TTEQ/USDG 0,05 % Uniswap V3 | 210 Tsd. $ | 8 % (DefiLlama 32 %) |
  | ProShares | TQQQB 3× Nasdaq 100 (BSC, bStocks) | TQQQB/USDT 0,25 % PancakeSwap | 115 Tsd. $ | 33 % |

  - Klein (unter 80 Tsd. $): TLTon, SGOVon, SQQQon (−3×), SPYon/USDC (Ethereum), wtSPYM und wtSGOV (ST0x, Base,
    Aero), INDA, IVVon, EEMon, IEMGon, IAUon, IBITon, ETHAon.
  - **Ohne nennenswerte Pools** (Token gibt es, meist von Ondo, unter 3 Tsd. $ Liquidität): Vanguard (21 Token, nur
    VTI mit 1,8 Tsd. $), VanEck, Franklin Templeton, WisdomTree, Fidelity, Schwab, ARK, Global X, Amundi, Xtrackers,
    JPMorgan, PIMCO, Grayscale, Bitwise, Sprott, First Trust, Janus Henderson. Backed (bCSPX = iShares Core S&P 500
    UCITS, bIB01 …) hat keine DEX-Liquidität. Fonds nur mit KYC (BUIDL, BENJI, FDIT, JTRSY, JAAA, VBILL) sind an DEXen
    nicht handelbar.
  - deSPXA („DeFi S&P 500“, Base) hat einen Aero-Pool mit USDC (≈ 1 Mio. $, 3–5 %); Herausgeber unklar, nicht im
    Katalog.
  - Fast alle Token der Tabelle stehen schon im Katalog (`src/rwa-data.ts`); TQQQB und SQQQon (gehebelt) fehlen.
  - Risiko für LPs: Die Aktie handelt nur zu Börsenzeiten, der Token rund um die Uhr. Kurslücken nach Wochenenden und
    Feiertagen treffen die Position (Impermanent Loss); hohe Gebühren-APR gehen oft mit solchen Sprüngen einher.
  - Die Skripte lagen im Scratchpad der Session (`research/families.mjs`, `etf-pools.mjs`, `etf-analyse.mjs`), nicht
    im Repo.

**Plan für 1.17.0:**
1. **Katalog** (`scripts/rwa-katalog.mjs`, danach neu erzeugen):
   - Art `index` („Krypto-Index“), Emittenten `reserve`, `indexcoop`, `alongside`.
   - Körbe (`RwaToken.basket`: Symbol und Anteil am Wert) über `totalAssets()` und Kurse von GeckoTerminal.
   - Die Aktien-Körbe von Reserve als Fonds (USA bzw. Branchen).
2. **ETF-Reiter:**
   - Je Token der beste Stablecoin-Pool aus dem Pool-Finder (nur Pools, die der Bot verwalten kann; TVL ab
     10 Tsd. $; keine Gambles), mit APR und „Im Bot anlegen“.
   - Chip „Mit Ertrag“ und Sortierung „APR“.
   - Zeile „Korb: BTC x % · …“; die Suche findet Index-Token auch über ihre Bestandteile („XRP“, „HYPE“).
   - Filter „Fonds“ nach dem Anbieter des Fonds (iShares, SPDR, Invesco, Vanguard …, aus dem Namen) neben dem
     Herausgeber des Tokens (Ondo, bStocks, Robinhood …); die Tabelle „Fonds-Token großer Anbieter“ ist die Vorlage.
3. **Pool-Finder:** Gruppe „Index“ (`PoolCategory` `index`).
4. Unit-Tests, App-Test, README, Release.

**Umgebung:** Die persönliche Umgebung „Trading-bot-“ (Id über `get_environment`; die Ids früherer Übergaben
stimmen nicht mehr). Am 16.12.2026 (Beginn der Arbeit an 1.17.0) fehlten dort CoinGecko und die RPCs; ergänzt wurden
api.coingecko.com, bsc-rpc.publicnode.com, ethereum-rpc.publicnode.com, arb1.arbitrum.io, pancake.xyz und (auf Frage
des Nutzers „Was ist mit dexscreener? Ist das schneller?“) api.dexscreener.com. Sie erlaubt damit zusätzlich zu den
Paket-Registries, GitHub und Googles Hosts:
- dl.google.com, yields.llama.fi, api.coingecko.com, api.geckoterminal.com, api.dexscreener.com, icons.llamao.fi
- earn-service.kyberswap.com, aggregator-api.kyberswap.com, api.merkl.xyz, api.paraswap.io, api.gopluslabs.io
- RPCs: mainnet.base.org, ethereum-rpc.publicnode.com, arb1.arbitrum.io, bsc-rpc.publicnode.com
- pancake.xyz

Die Werkzeuge liegen unter **`/opt/conan-tools`** (`android-sdk`, `gradle-8.14.9`, `tools` mit anvil und solc 0.7.6,
`maven-mirror.gradle`, `xlint.gradle`). Das Setup-Skript dafür ist seit dem 16.12.2026 (nach 1.16.1) an der Umgebung
gespeichert (siehe „Umgebung einrichten“); vorher stand dort keins, obwohl eine frühere Übergabe das meldete. Der
Keystore lag im Scratchpad (`keys/`), `android/keystore.properties` zeigt dorthin.

### Release 1.16.1 (flüssiger, Leisten springen nicht zurück, pancake.xyz)

**Aufträge des Nutzers (16.12.2026):**
- Mit einem Screenshot der Gruppenleiste des Pool-Finders: „Wenn ich in der leister btc eth nach rechts swipe springt
  er direkt wieder zurück … Suche bitte ebenso nach ähnlichen fehlerb und behebe sie“.
- Mit einem Video (Pool-Finder → „Zum Pool“ an einem PancakeSwap-Pool auf BSC): „Das läuft nicht flüssig. Das muss
  optimiert werden“; danach „App bauen“.

**Ursachen:**
- `AppUi.render` baut `<main>` ganz neu, sobald sich die Signatur ändert. Das lösen der Status-Timer (2 s), jede
  Prüfung der Positionen (`onChange` der Engine), der Pool-Finder und `RwaMarket` aus. Dabei gingen `scrollLeft` der
  Leisten, offene `<details>` und die Stelle unter dem Finger verloren.
- Der Reiter Pools hing an der vollen Signatur (Status, Protokoll, Uhr der Engine). Er baute deshalb etwa alle 15 s
  dutzende Pool-Karten neu, das Scrollen ruckelte.
- PancakeSwap ist umgezogen: `pancakeswap.finance/*` antwortet mit 302 auf `pancake.xyz/*` (gleiche Pfade),
  `www.pancake.xyz` mit 308 auf `pancake.xyz` (mit curl geprüft). `BrowserPane` kannte pancake.xyz nicht und gab die
  Umleitung an Chrome ab; in der App blieb ein leerer dunkler Bereich stehen.
- Der Fingerabdruck bei der Rückkehr aus Chrome kommt von der App-Sperre (Einstellung „Sperren nach: sofort“). Das ist
  gewollt und unverändert.

**Änderungen:**
- **`src/app/page-memory.ts`** (`PageMemory`, neu):
  - `save()`/`restore(view)`: `scrollLeft`/`scrollTop` gescrollter Kästen und offene `<details>` überstehen das
    Neuzeichnen. Schlüssel: Ansicht (`${tab}:${finderMode|swapMode}`), `data-key` des umgebenden Elements (die
    ETF-Karten tragen die Token-Id; `Attrs['data-key']` in `dom.ts`), Klasse, Text der `summary` und Index.
  - `busy()`: Ein Neuzeichnen, um das niemand gebeten hat, wartet, solange ein Finger liegt (höchstens `HELD_MS`
    10 s), bis `SETTLE_MS` 600 ms nach dem Loslassen, solange die Seite nach einer Berührung weiterschwingt (`FLING_MS`
    5 s) und solange Text markiert ist (`SELECTED_MS`, 30 s nach der letzten Berührung). Die Antwort auf einen Tipp
    (click/change/input/submit/keydown in den letzten `HANDLED_MS` 100 ms) wartet nie.
  - `AppUi.update(force)` holt ein Neuzeichnen bei `busy()` über `updateLater` nach (ein Timer, 600 ms).
    `pausedByHost` ruft `reset()`.
- **`pageSignature`** (`ui.ts`): Der Reiter Pools (auch Vaults und ETF) zeichnet nur für eigene Daten neu
  (`poolSignature`, Punkte der Reiter-Leiste aus `attention()`, Chains, Guthaben, Sperre, Stunde), nicht für Status,
  Protokoll oder Uhr der Engine. Vault-, ETF- und Bots-Ansicht melden Änderungen mit `update(true)`: sofort nach einem
  Tipp; was im Hintergrund ankommt, wartet über `busy()`.
- **pancake.xyz:** `BrowserPane.java` (`ORIGINS`, `isWalletSite`, Menü `SITES`), `isWalletOrigin`, `url` in
  `dexes.ts`, `dexPoolUrl` (BSC: `https://pancake.xyz/info/v3/pairs/<adresse>`). pancakeswap.finance bleibt erlaubt.
- `BrowserPane`: Springt schon die erste Seite nach außen (Verlauf leer), schließt sich der Bereich.
- README: die Stellen zu PancakeSwap; im Abschnitt für Entwickler `pageSignature` und `page-memory.ts`.

**Tests für 1.16.1 (alle grün):**
- `npm test` (245; neu `test/page-memory.test.ts` mit 3 Tests, pancake.xyz in `browser-wallet.test.ts` und
  `pool-sources.test.ts`) und `tsc`.
- `npm run test:app`: 120 ✔, „4513 in 728 Multicall3-Anfragen, 374 einzeln“. Neu im Pool-Finder: Die Leiste auf
  `scrollLeft` 120 und ein offener Abschnitt überstehen das Neuzeichnen; unter einem (künstlichen) Finger 1,5 s kein
  Neuzeichnen; eine Prüfung der Positionen (`aeroApp.onAlarm()`) baut die Seite nicht neu auf. Die DEX-Karte von
  PancakeSwap nennt pancake.xyz.
- `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert, Zertifikat geprüft.
- e2e nicht erneut (Bot-Kern unverändert). Nicht am Gerät geprüft.

### Release 1.16.0 (Bots erklärt, Positions-Schutz, Auflösen, ETF-Reiter)

**Aufträge des Nutzers für 1.16.0:**
- „Weiter Mit Übergabe“ (Plan unten).
- „Prüfe die sinnhaftigkeit der bisher gebauten Bots und analysiere nach besseren Alternativen“.
- „Der beste Pools Bereich bei Übersicht kann raus“.
- „oben rechts sollte Browser sein nicht mehr aero.xyz“.
- „Die App muss weiter optimiert werden, bis sie perfekt ist“.
- „Schaue bitte ob es etf auf den blockchains gibt wie den msci world. Falls ja neben Pools und vault als eigenen
  Reiter ETF anlegen. Bei Pools neben Btc, eth, stables etc auch Edelmetalle und Rohstoffe hinzufügen“.
- „Nicht nur defilama hab das gefühl dort ist nicht alles erfasst!“
- Erlaubnis, Umgebungen freizuschalten.
- Krypto-Baskets (siehe oben).

**Inhalt:**
- **Positionen auflösen:** Rebalancer-Ablauf `kind: 'exit'` (`src/state.ts`, `src/rebalancer.ts`):
  - Aus Gauge oder Farm holen, die ganze Liquidität abziehen, Gebühren und Rewards einsammeln.
  - Wahlweise in den Stablecoin des Paars tauschen (`poolStableIndex` in `prices.ts`). Liegt der Tausch mehr als
    5 % unter dem Marktkurs, unterbleibt er.
  - Danach ist die Position aus der App und steht unter „Beendete Positionen“ (Reiter Verlauf, `#beendet`).
  - Knopf „Auflösen“ an der Positionskarte (`exitDialog`, Fingerabdruck/PIN).
  - `engine.requestExit`, `exitPending`, `holdRebalance`.
  - e2e-Szenario X in `e2e/lokaler-test.ts` (grün).
- **Bot „Positions-Schutz“** (`GuardBot`, `checkGuard`, `guardNote` in `bots.ts`, `stepGuard` in `bot-runner.ts`):
  - Kurs-Grenze oder nachlaufend; löst `requestExit` aus.
  - Hält den automatischen Rebalance an, solange die Bedingung gilt (`GUARD_HOLD_MS`).
  - Ohne Limits, `urgent`.
  - Knopf „Schutz“ an der Positionskarte, `p.position-guard` „Geschützt: …“.
  - Nach dem Auslösen ist ein Schutz erledigt (`state.done`), auch im Testmodus. Die Karte sagt dann „Schutz im
    Testmodus ausgelöst: … Die Position bleibt; „Bearbeiten“ im Reiter Bots startet ihn neu.“ (vorher „Schutz aus“).
  - „Bearbeiten“ startet einen erledigten Schutz neu (`update()` setzt `done`, `armedAt`, `peakUsd` zurück).
- **Reiter Bots ausführlich:**
  - Vorlagen als Liste (`button.bots-template`, jetzt **6**) mit „So arbeitet er“ (`BOT_GUIDES`).
  - Karte mit „Was er tut“ (`botExplanation`, `modeExplanation`) und Limits von heute (`usedToday`).
  - „Passt zu dir“-Empfehlungen (`recommendations()`: Position ohne Schutz, untätige Stablecoins, wenig Gas).
- **Übersicht:**
  - „Beste Pools“ entfernt.
  - Schnellknopf **„Browser“** statt „aero.xyz“ (`browserDialog`: alle DEX-Seiten mit Wallet, DefiLlama,
    LlamaSwap, Adressfeld; fremde Seiten im Handy-Browser).
  - `BrowserPane.java` hat ein Menü ☰ mit denselben Seiten (`SITES`).

- **ETF-Reiter** (Reiter Pools, dritter Knopf „ETF“ neben Pools und Vaults, `finderMode 'etfs'`):
  - `src/rwa.ts` (rein):
    - Typen `RwaToken`/`RwaKind`/`RwaIssuer`.
    - Gruppen: Welt, USA, Länder, Branchen, Anleihen, Krypto, Edelmetalle, Rohstoffe.
    - `RWA_ISSUERS` mit Hinweis je Emittent, `RWA_FUND_NOTE`, `RWA_WORLD_NOTE`.
    - `rankRwa`/`hiddenIlliquid` (Suche, Chain, Emittent, „Handelbar“ ab 10 Tsd. $, Sortierung).
    - `rwaTokenAt(chainId, address)`, `rwaPoolCategory`.
    - GeckoTerminal: `rwaLiveUrls` (Token ab 1 Tsd. $ Liquidität, 30 je Aufruf, **9 Aufrufe**), `parseRwaLive`.
  - **`src/rwa-data.ts`** (190 KB, erzeugt):
    - 379 Token, davon 60 mit DEX-Liquidität und 38 ab 10 Tsd. $.
    - Erzeugt von **`scripts/rwa-katalog.mjs`** aus CoinGecko-Kategorien (tokenized ETFs/ETPs/Gold/Silber/
      Rohstoffe/Uran, die Emittenten Ondo, xStocks, Robinhood, bStocks, aus denen nur Fonds) und Liquidität von
      GeckoTerminal.
    - Aufruf: `NODE_USE_ENV_PROXY=1 node scripts/rwa-katalog.mjs <cache-ordner>`. CoinGecko braucht 25 s Pause
      je Aufruf, GeckoTerminal 6 s plus Wiederholung bei 429; ein Lauf dauert ohne Cache etwa 30 min. Der Cache
      macht einen Neustart billig.
  - `src/app/rwa-market.ts` (`RwaMarket`):
    - Ruft nacheinander ab (2,5 s Pause, bei 429 nach 20 s ein zweiter Versuch).
    - Speicher `rwaMarket`, 1 h gültig, `onLoaded`.
    - Die Top-Pools (`parseGeckoTopPools` in `pool-sources.ts`) gehen an den Pool-Finder (`takeRwaPools`).
  - `src/app/rwa-ui.ts` (`EtfView`):
    - Karte je Token mit Kurs, Liquidität, Volumen, Marktwert, Emittent, Chains mit dem größten Pool.
    - Knöpfe „Kaufen“, „Pools“ und Explorer.
    - Hinweis des Emittenten zugeklappt.
  - „Kaufen“ (`buyToken` in `ui.ts`):
    - Öffnet den Swap mit dem Token als Ziel (`swapPreset`, `openSwapTab(mode, preset)`) und zahlt mit dem größten
      Guthaben auf der Chain.
    - Ohne Guthaben dort: Karte `.swap-preset-missing` mit „Zur Bridge“.
  - „Pools“ setzt die Suche des Pool-Finders auf die Adresse.
- **Pool-Finder:**
  - Neue `PoolCategory` `metal` | `commodity` | `etf` (Gruppen Edelmetalle, Rohstoffe, ETFs), **nur über die
    Adresse** (`classify(symbol, chainId, addresses)`). Es gibt Fälschungen mit echten Namen, z. B. „URTHon“ mit
    angeblich 244 Mio. $.
  - GeckoTerminal-Netz `robinhood` (4663) und DEX `uniswap-v3-robinhood` ergänzt.
  - Gruppenreihe scrollt (`.segmented.groups.wide`).
- Tests:
  - `test/rwa.test.ts` (6, Fixture `test/fixtures/gecko-rwa-tokens.json`, echte Antwort PAXG/XAUt).
  - `npm test`: 242 grün, `tsc` grün.
  - App-Test:
    - Neuer Abschnitt „ETF-Finder“ (Screenshots `13c-etf-edelmetalle`, `13d-etf-suche`, `13e-pools-edelmetalle`).
      GeckoTerminal liefert dort erst nach `rwaLive = true` Daten, damit die Zählungen des Pool-Finders davor
      gleich bleiben.
    - Bots: 6 Vorlagen; Kauf-Limit und Stop-Loss automatisch; Trailing im Testmodus per `moveTo` ±70 Ticks;
      Gas-Wächter bis zur Notiz; Positions-Schutz am beobachteten CL50-Slot erst im Test, dann automatisch
      aufgelöst (Screenshot `38-schutz-test`).
    - Am Ende „10 von 10 Bots an“.

**Recherche-Ergebnis ETFs** (für die Antwort an den Nutzer und die README):
- **MSCI World:** Auf den Chains der App gibt es keinen Token mit nennenswertem Handel. Ondo „URTHon“ hat
  Supply 0, die Pools mit dem Namen sind Fälschungen.
- Am nächsten kommen:
  - VTx (Vanguard Total World, xStocks, fast nur auf Solana).
  - MSCI EAFE (IEFAon, EFAon) zusammen mit einem S&P-500-Token.
- Liquide Token (Snapshot 16.12.2026):

  | Token | Chain | Liquidität |
  |---|---|---|
  | PAXG | Ethereum | 13,4 Mio. $ |
  | PAXG | Base, Aero | 1,3 Mio. $ |
  | QQQB | BSC, bStocks | 6,7 Mio. $ |
  | XAUt | Ethereum | 5,2 Mio. $ |
  | SPY | Robinhood Chain | 4,5 Mio. $ |
  | FXIon | BSC | 2,0 Mio. $ |
  | GLD | Robinhood Chain | 1,8 Mio. $ |
  | QQQ | Robinhood Chain | 1,7 Mio. $ |
  | XAUt0 | BSC | 1,1 Mio. $ |
  | DGLD | Ethereum | 1,1 Mio. $ |
  | SPYB | BSC | 1,1 Mio. $ |
  | USO (Öl) | Robinhood Chain | 0,9 Mio. $ |
  | SLV | Robinhood Chain | 0,4 Mio. $ |
  | SGOV | Robinhood Chain | 0,35 Mio. $ |

- Die meisten Ondo- und Dinari-Token haben fast keine DEX-Liquidität.
- DGLD auf Base: DefiLlama meldet einen Fehler der Bridge im Februar 2026 (ungedeckte Token).
- Live-Daten (nur lesen): Mit dem Katalog ergeben die 9 GeckoTerminal-Aufrufe 847 Token mit Daten und 36 Pools, die
  der Bot verwalten kann. Beispiele: XAUt/USDT Pancake auf BSC, PAXG/XAUt Uniswap auf Ethereum, gld/USDG und
  USO/USDG Uniswap auf Robinhood Chain.

**Bewertung der Bots** (Auftrag „Sinnhaftigkeit prüfen“; für README und Antwort):

| Bot | Bewertung |
|---|---|
| Zins-Optimierer | sinnvoll: untätige Stablecoins verdienen ohne Impermanent Loss; Wechsel nur, wenn der Mehrertrag das Gas deckt |
| Ernte-Bot | sinnvoll, wenn Merkl-Rewards anfallen (z. B. Morpho); kleine Beträge lohnen wegen Gas nicht (Schwelle 5 $) |
| Sparplan | sinnvoll als Disziplin; schlägt den Markt nicht |
| Kurs-Order | Kauf-Limit, Gewinnmitnahme und Preisalarm sinnvoll; Stop-Loss und Trailing sind kein Börsen-Stop (die App prüft etwa jede Minute, im Tiefschlaf seltener) |
| Gas-Wächter | sinnvoll, damit Bot und Positionen nie ohne Gas stehen |

- **Größte Lücke:** Das meiste Geld liegt in den Positionen, und die hatten keinen Schutz. Der Rebalancer kauft in
  einem Crash immer wieder den fallenden Token nach. Deshalb gebaut: Positions-Schutz und „Auflösen“.
- Verworfen:
  - Arbitrage/MEV, Sniping, Copy-Trading (siehe 1.15.0).
  - Grid-Trading: Eine konzentrierte Position ist schon ein Grid.
  - Hebel und Loops: Liquidationsrisiko.
  - Funding-Arbitrage: braucht Perps oder eine Börse.

**Tests für 1.16.0 (alle grün, auf dem Endstand):**
- `npm test` (242) und `tsc`.
- `npm run test:app`: 120 ✔, „4417 in 712 Multicall3-Anfragen, 368 einzeln“. Erstmals ganz durch, mit Kauf-Limit,
  Stop-Loss, Trailing, Gas-Wächter, Positions-Schutz (Test, dann automatisch aufgelöst) und „10 von 10 Bots an“.
- `npm run e2e` (Aero A–I, S, T, L und X: 48 ✔, gut 5 min).
- `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert, Zertifikat geprüft.
- Nicht erneut: `e2e:uniswap`, `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4` und die Fork-Tests. Nicht am Gerät geprüft.

### Release 1.15.2 (APR im Pool-Finder)

Auftrag (zwei Screenshots: blackhole.xyz zeigt für CL1-AUSD/USDC „APR 2.5%“, der Pool-Finder der App für denselben
Pool 15.787 % und für einen jungen ETH-Pool auf Uniswap V4 auf Base, Quelle KyberSwap, 24.480 %): „Das passt doch
nicht wirklich“.

Ursachen:
- **KyberSwap Earn:** `lpApr`/`apr` ist bei jungen oder kleinen Pools, vor allem Uniswap V4, um das 6- bis 600-Fache
  überhöht. Beispiel: TVL 12.752 $ und `earnFee` 75,7 $ am Tag ergeben 216 % aus Gebühren, KyberSwap meldet 111.558 %.
  Die Launchpad-V4-Pools auf Base haben alle dieselbe Liquidität (3,876e22). Auf Ethereum ist `lpApr` ≈ 0,75 ×
  `earnFee` × 365 / TVL (Protokollgebühr). Auf L2s ist `earnFee` schon netto: ≈ 0,833 × Volumen × Gebühr bei Uniswap,
  0,68 bei PancakeSwap.
- **DefiLlama `apyMean30d`** ist ein ungewichteter Schnitt der Tage. Tage mit fast leerem Pool und beendete Rewards
  zählen voll. AUSD/USDC: Schnitt 15.786,7 %, heute 2,89 % (nur Rewards, `apyBase7d` 0).

Änderungen:
- `kyberFeeApr` (`pool-sources.ts`):
  - Tag = min(`lpApr`, `earnFee` × 365 / TVL).
  - Woche = min(`allApr7d` − Reward, Gebühr je Dollar Volumen × `volume7d` / 7 × 365 / TVL). Die Gebühr je Dollar
    ist `earnFee` / `volume1d`, sonst `feeTier`.
  - `apy` = Tag + Reward, `apyBase7d` = Woche.
- `meanDistorted` (`pools.ts`): Der Schnitt zählt nicht, wenn er über `MEAN_FACTOR` (2) × max(`apy`, `apyBase7d` +
  `apyReward`) + `MEAN_MARGIN` (10) liegt; `steadyApy` ist dann undefined.
- `shownWindow(pool, window)`: 30 Tage nur mit gültigem Schnitt, sonst 7 Tage (mit `apyBase7d`) oder 24 h. Danach
  richten sich `windowApy`, die Sortierung `apy30` (`comparableApy`), `dailyPer1000` und die besten Pools.
- Karte: Die Beschriftung nennt den gezeigten Zeitraum („APR 7 T“). Ein verzerrter Ø 30 Tage steht durchgestrichen da
  (`.pool-stat.mean-off`, `<s>`, aria-label „…, verzerrt, zählt nicht“). Erklärt unter „Wie die APR zu lesen ist“.
- Fixture `kyber-earn-pools.json`: Der künstliche Pool `0x1111…` hat jetzt `earnFee` 140.321,5. Seine Gebühren sind
  so absurd wie seine APR, er bleibt ausgeschlossen.

Live geprüft (nur lesen, Skripte danach gelöscht):
- Mit dem neuen Code: AUSD/USDC 2,89 % (Zeitraum 7 T); 151 von 2.580 Pools mit Schnitt gelten als verzerrt. Oben in
  der Liste stehen jetzt echte hohe Gebühren-APR kleiner Meme-Pools (z. B. auf BSC); der Standard hat keinen TVL-Filter.
- **Aero auf Base on-chain** über echte 24 h. Gerechnet wie DefiLlamas Adapter `aero-slipstream` (Quelltext über
  raw.githubusercontent.com; die GitHub-API ist für fremde Repos gesperrt): AERO aus der Differenz von
  `voter.projectedCumulativeRewardShare(gauge)` × (1 − Referral) × Preis × 365 / TVL. Neue Gauges haben kein
  `rewardRate()`.
  - USDC/cbBTC CL50: 124,6 %, DefiLlama 123,6 %.
  - O/USDC CL200: 1.363 %, DefiLlama 1.367 %.
  - WETH/USDC CL50/CL100 und AERO/USDC liegen 20–30 % über DefiLlama. DefiLlama nimmt einen älteren TVL, die AERO je
    Tag stimmen.
- Merkl stimmt mit den anderen Quellen überein. GeckoTerminal rechnet Volumen × Gebühr / TVL.
- **Base hat jetzt 0,2-s-Blöcke**: 43.200 Blöcke sind 2,4 h, 24 h sind 432.000 Blöcke. Der Rebalancer rechnet mit
  echten Blockzeiten (`stakeTiming`). Betroffen ist nur die V4-Positionssuche über Logs (`LOG_SPANS`): Sie deckt auf
  Base weniger Tage ab, der Hinweis „nur die letzten Tage“ stimmt weiter.
- Nicht prüfbar: Blackhole, Pharaoh und Thena on-chain (kein RPC für Avalanche und BSC in der Sandbox).
- Auffällig, nicht geändert: DefiLlama zeigt für viele Uniswap-V3-Pools auf OP Mainnet `apy` 0 (24 h), aber 7 Tage > 0.

**Tests für 1.15.2 (alle grün):**
- `npm test` (229) und `tsc`.
- `npm run test:app`: 102 ✔, „3272 in 507 Multicall3-Anfragen“. Neuer Screenshot `13b-pool-mittel-verzerrt`: Der
  XRP-Pool mit Schnitt 80 % zeigt „12 % APR 24 h“.
- `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert, Zertifikat geprüft.
- e2e nicht erneut (nur Pool-Finder geändert). Nicht am Gerät geprüft.

### Release 1.15.1 (Dollarwerte im Swap, Beträge der Bots)

Auftrag (mit Screenshot des Swap-Reiters): „Bei du bekommst muss auch der entsprechende Gegenwert in usd stehen und
nicht nur der Wert der Währung“. Dazu eine Frage mit einem Screenshot von „Sparplan anlegen“: Dort standen „Zahlen mit“
und „Kaufen“ beide auf ETH, als Betrag war 1 eingetragen. Gefragt: „Betrag je Kauf in Dollar oder in der Währung in der
gezahlt wird?“ Antwort: in der Währung bei „Zahlen mit“.

- **Swap, neue Felder:**
  - `SwapPlan.usdIn` und `usdOut`: Dollar je ganzem Token, aus dem Orakel der Wallet.
  - `SwapQuote.gasUsd`: Gas-Einheiten × Preis je Gas jetzt × Preis des Gas-Coins.
  - `SwapPlan.wayNote`: Text aus `wayNote()` (`trader.ts`). Er erklärt, warum der gewählte Weg weniger Token bringt
    als ein anderer: Gewählt wird nach Abzug des Gases.
  - Anlass: Im Screenshot war Velora als bester Weg markiert, obwohl KyberSwap und PancakeSwap vor Gas mehr zeigten.
    Die Wahl war richtig, ließ sich ohne Gas in der Anzeige aber nicht nachvollziehen.
- **Swap, Formular:**
  - Unter „Du bekommst“ steht `.swap-out-usd`, z. B. „≈ 1,36 $ (−0,03 %)“: der Unterschied zum Einsatz,
    `valueChange` färbt ab −1 % gelb und ab −3 % rot.
  - „Du zahlst“ nimmt nach dem Kurs denselben Preis wie der Plan.
  - Neue Zeilen „Mindestens … ≈ … $“ und „Gas (geschätzt)“.
  - Die Wege stehen als Tabelle `table.swap-quotes` (Weg | Token | Gas) statt als Chips. Die Zeilen sind `tr.swap-quote`,
    `.best` trägt einen Haken; darunter steht `.swap-way-note`.
- **Swap, Bestätigung:** Betrag, Ergebnis, Minimum und Gas mit „(≈ x $)“. Der Vorsprung des besten Wegs steht in Dollar
  (`leadText`); vorher stand er in Prozent mit einer Stelle, oft „0 %“.
- **Max-Knopf:** In Swap, Senden und „Position anlegen“ schreibt er das Dezimalkomma (`fieldAmount`): „1,360626“ statt
  „1.360626“. Alle Parser dieser Felder lesen das Komma.
- **Bridge:** Neben „Nach“ steht der Dollarwert von Relay (`quote.usdOut`).
- **Bots, Betragsfelder:** Sie nennen den Token („Betrag je Kauf in USDC“, „Betrag des Kaufs in USDC“, „Bleibt im
  Wallet in USDC“; `tokenAmount` in `bots-ui.ts`). Darunter zeigt `.bots-amount-usd` „≈ x $“. Bei Sparplan und
  Kauf-Limit warnt es, wenn der Betrag über „Höchstens je Aktion“ liegt.
- **Bots, Vorwahl neuer Bots** (`prefer` an `tokenSelect`):
  - Sparplan: zahlt mit dem Stablecoin mit dem meisten Dollar im Wallet und kauft den Gas-Coin. `preferredStable`
    nimmt zuerst die Stablecoins des Orakels, nur ohne solche einen nach Symbol.
  - Kurs-Order: Token ist der Gas-Coin, Gegen-Token ein Stablecoin.
  - Vorher standen beide Felder auf ETH, das Speichern lehnte ab.

**Tests für 1.15.1 (alle grün):**
- `npm test` (228, neu ist `wayNote` in `test/trader.test.ts`) und `tsc`.
- `npm run test:app`: 102 ✔, „3213 in 496 Multicall3-Anfragen“. Geprüft werden die Dollarwerte im Swap und in der
  Bestätigung, der Dollarwert der Bridge sowie Vorwahl, Einheit und Dollarwert im Sparplan-Formular mit der Warnung
  über dem Limit.
- `npm run e2e:uniswap-v4` (V1–V6; V5 tauscht über den Trader im Node-Prozess).
- `assembleRelease`/`lintRelease` mit `-Xlint:all`: 0 Lint-Hinweise, 0 javac-Warnungen. Signiert, Zertifikat geprüft.
- Nach dem App-Test kamen nur noch der Text „kein Angebot“ und das CSS des Hakens dazu; geprüft mit
  `preview-css.mjs`.
- Nicht am Gerät geprüft.
- Im App-Test zeigt der Swap „≈ 31,72 $ (+5,74 %)“. Grund: Die Wallet bewertet WETH aus einem anderen lokalen Pool,
  dessen Preis frühere Szenarien verschoben haben, und ohne Arbitrage gleicht ihn niemand an. Der Test prüft deshalb
  nur einen Bereich.

### Als Nächstes (Auftrag vom 16.12.2026, nach 1.15.2)

„Der Bot-Bereich muss detaillierter dargestellt werden, mit Erklärung, was der Bot tut“, „Funktionieren denn alle
Bots?“ Geplant als 1.16.0. Die Session hat nach dem Release von 1.15.2 auf Wunsch des Nutzers („Sofort alles sichern
und Übergabe schreiben“) hier aufgehört: Der Plan unten ist fertig, Code dafür gibt es noch nicht.

1. **Reiter Bots ausführlicher** (`src/app/bots-ui.ts`, Texte in `src/bots.ts`):
   - **Vorlagen** (`templatesCard`) als Liste statt Kacheln. Je Zeile: Symbol, Name, Kurztext und ein Knopf
     „Anlegen“. Der Knopf behält die Klasse `bots-template` und das aria-label `${Name} anlegen`: Der App-Test zählt
     5 davon und klickt über diesen Namen. Darunter zugeklappt „So arbeitet er“ mit Wann / Was / Schutz / Beispiel
     (`dl`). Ein `details` darf nicht in einem `button` liegen, deshalb keine Kacheln mehr.
   - **Formular** (`editDialog`): statt des Kurztexts dieselbe Erklärung, bei neuen Bots aufgeklappt.
   - **Bot-Karte** (`botCard`):
     - Block „Was er tut“ aus einer neuen reinen Funktion `botExplanation(bot, { chainName, gasSymbol })` in
       `bots.ts`: Sätze mit den Einstellungen. `bots.ts` importiert nichts, Chain-Namen kommen als Parameter.
     - Dazu `modeExplanation(bot)`.
     - Limits mit dem Verbrauch von heute. Nur Anzeige: `state.day === dayKey(now)` ? `dayUsd`/`dayActions` : 0.
     - Die Statuszeile (`state.note`) als „Stand“ beschriften.
     - `botSummary` bleibt als Untertitel; der App-Test sucht „100 USDC → WETH täglich“.
   - Unit-Tests für `botExplanation` und `modeExplanation`.
2. **Gas-Wächter, Stop-Loss, Trailing-Stop und Kauf-Limit in den App-Test** (Kurse über Tausche in den lokalen Pools
   bewegen). Bisher sind sie nur in Unit-Tests geprüft. Danach Release 1.16.0.
3. ~~APR im Pool-Finder live prüfen~~: erledigt mit 1.15.2 (siehe dort). Offen bleibt die Prüfung on-chain für
   Avalanche und BSC (Blackhole, Pharaoh, Thena); dafür braucht die Umgebung deren RPCs.

**Was die Bots tun** (in `bot-runner.ts` nachgelesen, Grundlage für die Texte):

- **Sparplan:**
  - Der erste Kauf kommt beim ersten Durchlauf nach dem Anlegen (`nextAt` leer), danach alle `everyHours`.
    Verpasste Termine werden nicht nachgeholt (`nextSchedule`).
  - Über der Kaufgrenze lässt er den Kauf aus.
  - „Mehr bei Rücksetzern“: das 1,5-Fache bei einem Kurs mindestens 10 % unter dem 30-Tage-Schnitt, die Hälfte
    mindestens 20 % darüber, erst ab 7 Tageskursen.
  - Außerhalb des Testmodus wird der Betrag auf den Platz der Limits gekürzt (`cutToRoom`). Bei zu wenig Guthaben
    lässt er den Kauf aus.
  - Das Gas darf höchstens 5 % des Betrags kosten.
- **Kurs-Order:**
  - Kurse sind höchstens 5 s alt. Er löst aus, wenn die Bedingung bei zwei Prüfungen mindestens 10 s auseinander
    gilt.
  - Ein Verkauf nimmt beim ersten Auslösen den Anteil des verfügbaren Guthabens (ohne den Rest der Positionen). Dann
    geht es in Schritten innerhalb der Limits weiter, danach ist die Order erledigt.
  - Stop-Loss, Trailing-Stop und Gas-Wächter sind `urgent`: Sie handeln auch über der Gasgrenze der Chain.
  - Der Preisalarm meldet sich einmal.
- **Gas-Wächter:**
  - Prüft alle 10 min, handelt auf einer Chain je Durchlauf.
  - Unter `minUsd` kauft er bis `targetUsd` nach, bezahlt mit dem Stablecoin mit den meisten Dollar.
  - Das Gas darf höchstens 15 % kosten.
- **Zins-Optimierer:**
  - Prüft alle 6 h.
  - Kommt in Frage: ein Vault des Vault-Finders, in den die App einzahlen kann, mit dem gleichen Token, TVL ab
    `minTvlUsd` und mindestens 14 Tagen Daten.
  - Der Zins ist min(Basis, Schnitt), ohne Rewards (`countedApy`).
  - Er zahlt ab 20 $ ein.
  - Er wechselt, wenn ein anderer Vault 24 h lang mindestens `minAdvantage` Punkte besser ist und der Mehrertrag
    eines Monats mindestens 3 × das Gas ist (1 Mio. Gas-Einheiten).
- **Ernte-Bot:**
  - Prüft jede Chain alle `everyHours`.
  - Er fragt die Merkl-API. Die Root der API muss gleich der Root am Vertrag sein. Abgeholt wird `amount − claimed`.
  - Das Abholen zählt nicht gegen die Limits (`limited: false`).
  - Getauscht wird nur, was das Abholen gebracht hat, innerhalb der Limits.

Kleinigkeiten:
- Der Screenshot `30-bots-leer` zeigt noch Meldungen (Toasts) aus dem Vault-Test. Vor dem Screenshot warten, bis sie
  weg sind.
- In allen Screenshots stehen Leerzeichen um Bindestriche („Zins - Optimierer“, „Pool - Finder“). Vermutlich liegt
  das an der Schrift im Headless-Chromium; am Gerät nicht geprüft.

### Release 1.15.0 (Bots)

Auftrag: „Ich hätte Interesse an sowas wie einen Trading-Bot … Die App soll am Ende eigentlich alles automatisiert
machen … Was hast du für Ideen?“, dann „Deine Ideen gefallen mir … so dass ich meinen Profit maximieren kann“.
Vorgeschlagen und gebaut: Zins-Optimierer, Ernte-Bot (Merkl), Sparplan, Kurs-Order, Gas-Wächter. **Abgeraten und nicht
gebaut:** Arbitrage/MEV (gegen spezialisierte Bots chancenlos, Verlust durch Gas), Memecoin-Sniping (meist Betrug,
Honeypots), Copy-Trading (Verzögerung, man kauft den Ausstieg anderer). Gründe stehen in der README.

- **Reiter Bots** (8. Reiter, nach Swap; Punkt am Reiter, wenn ein Vorschlag wartet oder ein Bot Fehler hat, und
  für Vorschläge der Hinweis `section.bots-notice` auf der Übersicht). Modi: **Testmodus** (Standard für neue Bots:
  rechnet mit echten Kursen, sendet nichts, Verlauf „Test, nichts gesendet“), **Vorher fragen** (Vorschlag mit
  Benachrichtigung, gilt 1 h, „Ausführen“ mit Fingerabdruck/PIN), **Automatisch** (einmal mit Fingerabdruck/PIN
  bestätigt). Limits je Aktion und
  je Tag in Dollar (höchstens 24 Aktionen am Tag), Schalter „Bots aktiv“ = Not-Aus (wieder an nur mit
  Fingerabdruck/PIN). Preisalarme melden nur: Abzeichen „Nur Meldung“, im Formular ohne Modus und Limits.
- Die Bots: **Zins-Optimierer** (Stablecoin in den besten einzahlbaren Vault des Vault-Finders; Wechsel erst, wenn ein
  anderer 24 h lang um `minAdvantage` Prozentpunkte besser ist; „Bleibt im Wallet“), **Ernte-Bot** (Merkl-Rewards
  ab einem Dollarwert abholen, in einen Stablecoin oder den Gas-Coin tauschen oder behalten), **Sparplan** (fester
  Betrag in festem Abstand, Kaufgrenze, optional 1,5-fach 10 % unter dem 30-Tage-Schnitt und halb so viel 20 %
  darüber), **Kurs-Order** (Kauf-Limit, Gewinnmitnahme, Stop-Loss, Trailing-Stop, Preisalarm über/unter; löst erst aus,
  wenn die Bedingung bei zwei Prüfungen mindestens 10 s auseinander gilt; große Orders in Schritten innerhalb der
  Limits), **Gas-Wächter** (kauft Gas-Coin nach, wenn er unter eine Dollar-Grenze fällt, mit dem größten Stablecoin).
- **Regeln rein** in `src/bots.ts`: Typen (`BotSettings` je Art), `checkBot`, `loadBots`/`parseState`, Limits
  (`limitProblem`, `roomUsd`, `rollDay`), `nextSchedule`, `checkOrder`, `dipFactor`, `yieldStep`, `claimSelection`,
  `gasTopUpUsd`, Texte (`botSummary`, `orderNote`). Beträge aus den Formularen über `normalizeAmount` (wie
  `parseDecimal`: „45.403“ ist 45403, „1.234,5“ ist 1234.5), Anzeige `amountLabel`, Formularwert `amountInput`.
- `src/merkl.ts`: Merkl-API (`api.merkl.xyz/v4/users/{addr}/rewards?chainId=`, fragt mit der Wallet-Adresse),
  `parseMerklRewards`, Distributor `0x3Ef3…d9Ae` (`claim(users, tokens, amounts, proofs)`, `getMerkleRoot`,
  `claimed(user, token)`). Vor dem Claim: Root der API = Root am Vertrag, sonst wartet der Bot; abgeholt wird
  `amount − claimed` am Vertrag (die API hinkt nach einem Claim nach).
- `src/app/bot-runner.ts` (`BotRunner`): läuft nach jedem Durchlauf der Positionen (`new CycleDriver(engine, host,
  () => ui.runBots())` in `main.ts`), nur mit „Bot im Hintergrund“; „Jetzt prüfen“ geht immer und ist ein
  zusätzlicher Lauf (der geplante Termin von Sparplan und Ernte bleibt). Einstellungen in `settings.bots`, Zustand je
  Bot unter `bot/<id>` (Verlauf, Tageszähler, Vorschlag); „Wallet entfernen“ löscht beides. Tausche über
  `Trader.prepareSwap`/`swap` (Meta-Aggregator), Vaults über `VaultTrader` (Einzahlungen erscheinen in „Meine
  Vaults“), Claim über `sendAndWait` unter `sendLock`. Nie während eines offenen Rebalance (`engine.chainBusy`), nie
  den Rest der Positionen (`engine.positionTokensOn`), Gas-Reserve für weitere Transaktionen, Gasgrenze der Chain
  (außer Stop-Loss, Trailing und Gas-Wächter), Gas höchstens 5 % des Werts (Gas-Wächter 15 %), Verlustschutz beim
  Tausch, nach 5 Fehlern in Folge aus (mit Meldung). Kurs-Orders lesen Kurse höchstens 5 s alt
  (`PriceOracle.usd(address, maxAgeMs)`).
- `src/app/bots-ui.ts` (`BotsView`): Statuskarte mit Not-Aus, Vorschläge, Karte je Bot (Verlauf zugeklappt),
  Vorlagen, Formular `editDialog`. CSS-Präfix `bots-` (`.bot-card` gehört der Karte „Bot im Hintergrund“).
  `glueUnits` setzt ein geschütztes Leerzeichen zwischen Zahl und „$“/„%“ (vorher brach „3.001,95 $“ vor dem „$“
  um); der Zeitpunkt „nächste Prüfung“ fehlt, wenn der Hinweis ihn schon nennt.
- Reiter-Leiste mit acht Reitern: `flex: 1 1 auto` statt `flex: 1` (bei 412 px berührten sich „Übersicht“ und
  „Positionen“; jetzt mindestens 8 px Abstand bei 412 px, 5,7 px bei 360 px), bei ≤ 340 px Symbole 32 px breit.
- App-Test, neuer Abschnitt „bots“ (Screenshots 30–37): Sparplan im Testmodus, dann automatisch (100 USDC → WETH im
  lokalen Pool, nur ein Kauf am Tag), Preisalarm, Gewinnmitnahme „Vorher fragen“ (Vorschlag, Hinweis auf der
  Übersicht, Ausführen), Zins-Optimierer (MockVault, Freigabe danach 0), Ernte-Bot gegen `MockMerklDistributor`
  (`e2e/Mocks.sol`, prüft den Merkle-Beweis wie der echte; eingestellt über `contracts.merklDistributor`; die
  Merkl-API spielt `__apiRequest` nach), Not-Aus. Im App-Test laufen die Bots etwa alle 2 s (`fakeNative.cycleEnd`).

**Tests für 1.15.0 (alle grün, auf dem Endstand):** `npm test` (227, neu `test/bots.test.ts`, `test/merkl.test.ts`,
`test/bot-runner.test.ts` mit Fakes für Trader, Vaults, Engine und Kette), `tsc`, `npm run test:app` (102 ✔, „3213 in
497 Multicall3-Anfragen“; der ganze Lauf dauerte diesmal nur gut 2 min), `npm run e2e` (Aero A–I, S, T, L: 44 ✔),
`assembleRelease`/`lintRelease` mit `-Xlint:all` (0 Lint-Hinweise, 0 javac-Warnungen), signiert, Zertifikat geprüft.
Nicht erneut gelaufen: `e2e:uniswap`, `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4` und die Fork-Tests (der Rebalancer
hat nur den lesenden Helfer `walletTokens` dazubekommen, Trader und DEX-Adapter sind unverändert). Nicht am Gerät
geprüft.

### Offen nach 1.15.0 (gilt weiter nach 1.15.2)

1. **Am Handy prüfen** (nur der Nutzer): Reiter Bots (Leiste mit acht Reitern), einen Sparplan erst im Testmodus,
   dann mit kleinem Betrag automatisch; „Vorher fragen“ mit Benachrichtigung; Zins-Optimierer mit einem kleinen Betrag;
   Ernte-Bot mit echten Merkl-Rewards (z. B. aus Morpho-Vaults); Not-Aus.
2. Nicht im App-Test, nur in Unit-Tests: Gas-Wächter, Stop-Loss, Trailing-Stop, Kauf-Limit. Kein Fork-Test gegen den
   echten Merkl-Distributor (bräuchte eine Adresse mit offenen Rewards).
3. Swap, Senden und „Position anlegen“ lesen getippte Beträge mit `parseAmount` (`trader.ts`): „1.000“ ist dort 1
   (die Bestätigung zeigt den Betrag). Die Bots lesen wie die Zahlenfelder (`normalizeAmount`). Vereinheitlichen?
   Seit 1.15.1 schreibt „Max“ das Komma (`fieldAmount`), so passen beide Leseweisen zu dem, was „Max“ einträgt.
4. Die Punkte aus „Offen nach 1.14.1“ und davor gelten weiter.

### Release 1.14.1 (Feinschliff)

Auftrag: dieselbe Nachricht wie für 1.14.0 kam nach einem Neustart der Session noch einmal („alles implementieren
und nichts vergessen“, „optisch alles optimieren, insbesondere DEXe und Pools“, „Logos abgeschnitten“). Alles daraus
war in 1.14.0; 1.14.1 behebt die Kleinigkeiten, die in den Screenshots von 1.14.0 noch auffielen:

- **Protokoll-Logos eingebaut:** `scripts/dex-logos.mjs` schreibt zusätzlich `PROTOCOL_LOGOS` (48 px WebP, je
  DefiLlama-Slug) in `src/app/dex-logo-data.ts`: alle Protokolle aus `PROTOCOLS` in `src/vaults.ts` (das Skript liest
  die Schlüssel dort) plus `defillama` und `llamaswap`. `protocolLogoUrl(slug)` nimmt zuerst das eingebaute Logo, sonst
  den Logo-Dienst. Die Karte „DefiLlama“ zeigt für LlamaSwap dessen Logo. Datei jetzt 126 KB. Neue Protokolle im
  Vault-Finder: Skript neu laufen lassen (`NODE_USE_ENV_PROXY=1 node scripts/dex-logos.mjs`, braucht icons.llamao.fi).
- **Auswahl-Chips** (`.tag-chips`, Pools und Vaults): Reihe läuft bis zum Kartenrand (`margin-right: -14px`, das
  Padding von `.pool-finder`), `mask-image` blendet die letzten 36 px aus, `::after` als Abstandshalter (Padding am
  Ende einer scrollenden Flex-Reihe scrollt in älteren WebViews nicht mit).
- **DEX-Kacheln:** Zähler `.dex-tile-count` als Pille in einer dritten Spalte statt absolut über dem Logo;
  `column-gap: 0` und Logo-Spalte 48 px, sonst nimmt die leere Zählerspalte den Namen 10 px weg („PancakeSwap V3“
  brach um). Titel „1 Position“/„n Positionen“.
- **Vault-Finder:** Standard-Filter `minTvlUsd: 0` (vorher 1 Mio. $), wie bei den Pools. Die Daten von `Yields.java`
  beginnen weiter bei 100 Tsd. $ TVL.
- App-Test: prüft, dass die Logos von Morpho und Aave in der Vault-Karte und die der DefiLlama-Karte `data:` sind
  und die Seite für Morpho den Logo-Dienst nicht mehr fragt (vorher prüfte er das Gegenteil).

**Tests für 1.14.1 (alle grün):** `npm test` (199), `tsc`, `npm run test:app` (86 ✔, „2606 in 387
Multicall3-Anfragen“), `assembleRelease`/`lintRelease` mit `-Xlint:all` (0 Lint-Hinweise, 0 javac-Warnungen), signiert,
Zertifikat geprüft. e2e-Suiten nicht erneut (Bot-Kern unverändert, nur Oberfläche). Nicht am Gerät geprüft.

### Release 1.14.0 (Swap, DEXe und Pools wie bei KyberSwap)

Auftrag: „Dringend weiter optimieren“: der Swap mit Aggregator fehlte im Release, Aero in die DEXe und „Aero“ →
„Positionen“, Pools und DEXe optisch nach dem Vorbild KyberSwap, APR hoch → niedrig und niedrig → hoch, 50-Tsd.-$-
Minimum weg, „alles implementieren und nichts vergessen“, „bei DEXen sind manche Logos abgeschnitten“.

- **Zusammengeführt aus great-hopper** (Details unten unter „Aus dem Branch great-hopper“): Meta-Aggregator im Trader
  (direkte Pools, KyberSwap, Velora; Wahl nach Gas), Reiter Positionen (alle DEXe), DEXe (mit Aero), Swap (Tauschen |
  Bridge), Pool-Finder mit DefiLlama, KyberSwap Earn, Merkl, GeckoTerminal, Gambles, GoPlus, Anlegen per Adresse.
  Konflikte mit 1.13.0 in `README.md`, `src/pools.ts` (`botDex`: V4-Hook-Regel und Thena nur mit Farm),
  `src/app/trader.ts` (`farmOf` und `locateV3` mit Adresse) gelöst.
- **Pool-Finder** (`poolFinderCard`, `poolRow`, `poolResults` in `ui.ts`): Suchfeld mit Lupe, Auswahl-Chips mit Symbolen
  (`icons.ts`: flame, trend, dice, medal, wave, sprout, sort), Chain und Protokoll als Auswahl mit Logo (`.finder-pick`),
  Sortierzeile `.segmented.sorts` plus Knopf `.sort-direction` („Hoch zuerst“/„Niedrig zuerst“, aria-label „Reihenfolge
  hoch → niedrig, umdrehen“), „APR über“ (`.segmented.windows`), unter „Weitere Filter“ TVL ab (Standard **0**),
  Sortieren, Reihenfolge. Pool-Karte: Logos mit Chain-Abzeichen (`.pool-chain`), Paar + Gebühren-Pille, DEX · Chain,
  APR groß, Balken Gebühren/Rewards (`.apr-bar`, Breiten per `element.style`, die CSP erlaubt keine style-Attribute),
  Raster mit 6 Werten (`.pool-stat`), Abzeichen, Knöpfe „Im Bot anlegen“ (grün), „Zum Pool“, Verlauf (Symbol,
  aria-label „Verlauf“) und Stern (in der Knopfzeile, damit Paar und DEX im Kopf nicht abgeschnitten werden; lange
  Namen brechen um), Zeile „Quelle: …“ (Link, `.pool-foot` ist ein Block). Kein Rang mehr. „Im Pool-Finder
  vergleichen“ (Hinweis „Besserer Pool“) setzt kein verstecktes `botOnly` mehr (es gab keinen Schalter, es zurückzunehmen).
  Der Finder zeigt nur Pools, in die der Bot einzahlen kann (aus great-hopper); der App-Test erwartet für „weth usdc“
  deshalb 2 Pools (das alte Aerodrome-Slipstream fehlt).
- **Vault-Finder** (`vault-ui.ts`) im selben Aussehen: Suchfeld mit Lupe, Chips „In der App einzahlbar“ (aria-label „Nur
  in der App einzahlbar“, ersetzt den Schalter), Art, „Ohne Reward-Token“, Gruppen `.segmented.groups.vault-groups`,
  Chain/Protokoll als `.finder-pick`, Sortierung mit Richtung (`VaultFilter.ascending`, `rankVaults`), Vault-Karte wie
  die Pool-Karte (CSS-Regeln für `.pool-list` und `.vault-list` gemeinsam, bewusst ohne `:is()` für ältere
  WebViews; Balken Basis/Rewards, 6 Werte, „Einzahlen“ grün,
  „Zum Vault“, Verlauf als Symbol). Kein Rang mehr.
- **TVL:** Standard-Filter `minTvlUsd: 0`, `MIN_TVL_USD` (DefiLlama-Liste, `pools.ts` und `Yields.java`) 1.000 $ statt
  10.000 $; `keepBest` behält auch die kleinsten APR und TVL (aufsteigend).
- **DEXe:** Kacheln in zwei Spalten (`.dex-grid .dex-tile`, Logo links, Name, Zahl der Chains, Zähler der eigenen
  Positionen), darunter `dexCard` (Logo, Name, Host, Chains als Chips, Merkmale `dexFeatures`, Text `dexText`, „Öffnen“,
  „Pools im Finder“ setzt den Filter des Finders auf den DEX, „Deine Positionen (n)“). Die Klasse `aero` trägt nur die
  Karte von Aero (App-Test). Vorher eine `.segmented.dex-picker`-Reihe mit 10 Knöpfen: Logos und Namen abgeschnitten.
- **Logos:** `.token-logo` und `.inline-logo` mit `object-fit: contain`, DEX-Logos als abgerundete Quadrate
  (`inlineLogo(url, 'dex')`, Klasse `.inline-logo.dex`), Bridge-Chain-Logos ebenfalls `contain`. **Neu
  `src/app/dex-logo-data.ts`** (erzeugt von `NODE_USE_ENV_PROXY=1 node scripts/dex-logos.mjs` aus DefiLlamas
  Protokoll-Icons, 96 px WebP, 36 KB): QuickSwap, Camelot, Pharaoh, Blackhole, Thena eingebaut (vorher über
  `/logo` aus dem Netz, im App-Test graue Kreise); `ADDRESS_LOGOS` gibt PHAR, BLACK und THE das Logo ihres DEX.
  Die Sandbox braucht dafür icons.llamao.fi (in der Umgebung „Trading-bot-“ seit 16.12.2026 erlaubt).
- **Swap** (`swapForm`): „Du zahlst“ (Betrag groß, Token-Pille mit Logo und Symbol, darüber die unsichtbare `select`
  „Von“, Guthaben, Max, Dollarwert, Chain), Knopf „Richtung umdrehen“ (`.swap-flip`, nur wenn der Ziel-Token im
  Wallet ist), „Du bekommst“ (`.swap-out`, `select` „Zu“). **Live-Kurs:** 600 ms nach jeder Änderung `prepareSwap`
  (ältere Antworten verworfen), zeigt Ergebnis, Minimum, Kurs, besten Weg, alle Wege (`.swap-quote`, der beste grün).
  „Tauschen“ nimmt den Plan, wenn er jünger als 30 s und für dieselben Eingaben ist, sonst neu. Darunter „Letzte
  Tausche“ (`recentSwapsCard`, aus `WalletHistory`). Der alte Dialog `swapDialog` ist entfernt.
- **Neu `scripts/preview-css.mjs`:** Der App-Test speichert jede Seite auch als HTML (`dist/screenshots/<name>.html`);
  `node scripts/preview-css.mjs 13-pool-finder 22-dexe 18a-swap` zeigt sie mit dem aktuellen `web/style.css`
  (`<name>-preview.png`), ohne den ganzen Test (15 min).
- App-Test: neue Prüfungen (Pool-Karte mit 6 Werten, APR auf- und absteigend über den Knopf, 10 DEX-Kacheln mit Zähler,
  Live-Kurs im Swap mit Vergleich, „Letzte Tausche“), neue Screenshots `22-dexe`, `18a-swap`.
- Live geprüft (nur lesen): KyberSwap Earn (299 Pools in 3 Listen), Merkl (22), GeckoTerminal (eth, optimism, bsc);
  die V4-Pools in KyberSwaps Liste haben alle Hook 0, ihre Gebühren reichen bis 99 % (Betrug; `MAX_FEE` 3 % filtert).
  KyberSwap Earn führt Blackhole, Thena und Pharaoh nicht.

**Tests für 1.14.0 (alle grün, auf dem Endstand):** `npm test` (199), `tsc`, `npm run test:app` (86 ✔, „2606 in 387
Multicall3-Anfragen“), `npm run e2e` (Aero A–I, S, T, L: 44 ✔), `e2e:uniswap`, `e2e:pancake`, `e2e:sushi` (je U1–U4),
`e2e:uniswap-v4` (V1–V6), `assembleRelease`/`lintRelease` mit `-Xlint:all` (0 Lint-Hinweise, 0 javac-Warnungen),
signiert, Zertifikat geprüft (SHA-256 wie unten). Nicht gelaufen: die Fork-Tests (`e2e:uniswap-v4-fork`,
`fork:anlegen`, `e2e:pharaoh-fork`, `e2e:integral-fork`; die RPCs dafür fehlen in der Umgebung, der Bot-Kern ist seit
1.13.0 unverändert) und ein Fork-Test des Meta-Aggregators mit Velora (nur Kurs und geprüfte Transaktion live, siehe
great-hopper). Nicht am Gerät geprüft.

### Offen nach 1.14.1

1. **Am Handy prüfen** (nur der Nutzer): Swap-Reiter (Live-Kurs beim Tippen, „Bester Weg“, Vergleich der Wege, ein
   kleiner Tausch, „Letzte Tausche“), Reiter Positionen und DEXe (Kacheln, Logos), Pool-Finder (Karten, Sortierung
   auf/ab, Gambles, „Im Bot anlegen“, Chips blenden am Rand aus), Vault-Finder (Protokoll-Logos), GoPlus-Hinweis bei
   einem unbekannten Token.
2. Fork-Test für den Meta-Aggregator (KyberSwap und Velora ausgeführt, nicht nur geprüft) und für das Anlegen per
   Pool-Adresse; braucht RPCs in der Umgebung (siehe „Umgebung einrichten“).
3. Die Punkte aus 1.13.0 und davor (unten) gelten weiter.

### Aus dem Branch great-hopper (in 1.14.0 released; Stand der damaligen Übergabe, die offenen Punkte darin sind erledigt)

**Neuester Stand (überholt die Liste „Halb fertig“ unten):** `tsc` grün, `npm test` grün (189 + neue Tests
`test/velora.test.ts` 3, `test/token-safety.test.ts` 1). Umgesetzt: Meta-Aggregator im Trader (direkte Pools,
KyberSwap, Velora; Wahl nach Gas, `SwapPlan.quotes`, Zeile „Verglichen: …“), Anlegen per Adresse/V4-Pool-ID
(`locateV3`/`v4KeyOf`), Pool-Finder-Oberfläche (Gambles-Chip, Sortierzeile `.segmented.sorts` mit auf/ab,
Quellen-Abzeichen, `.finder-sources`, „Zum Pool“ über `dexPoolUrl`), Reiter Positionen (alle)/DEXe (mit Aero, Standard
Aero)/Swap (`.swap-modes` Tauschen | Bridge, Karte `.swap-card`), GoPlus (`src/app/token-safety.ts`) im
Anlegen-Dialog, README. Live geprüft (nur Kurs und geprüfte Transaktion, nichts gesendet): KyberSwap und Velora
für 0,1 WETH → USDC auf Base. **Offen:** `npm run test:app` war zuletzt im Lauf (angepasst: Reiter, Swap-Karte,
Pool-Finder 6 Pools, Sortierung, Gambles; weitere Fehlstellen möglich), danach e2e-Suiten, `assembleRelease`/
`lintRelease`, Release 1.13.0 (versionCode 29) mit Zertifikatsprüfung, Push auf main nach Vorfahren-Prüfung.


Wünsche des Nutzers (Session-Limit erreicht, Arbeit mittendrin gesichert; `main` ist unverändert 1.12.0):
1. Pool-Finder mit mehr Quellen als DefiLlama, „Gambles“ mit sehr hohen APR wie bei KyberSwap Earn, nach APR sortierbar.
2. Reiter „Swap“, bei jedem Tausch **automatisch der beste Aggregator**; Reiter „Aero“ → „Positionen“ (alle
   Positionen aller DEXe), Aero in den Reiter DEXe zu den anderen DEXen.
3. „Der Bot muss in alle angezeigten Pools einzahlen können“: Finder zeigt nur Pools, die der Bot verwalten kann.

Fertig (Unit-Tests grün: `npx tsx --test test/pool-sources.test.ts test/pools.test.ts`, 16):
- `src/pool-sources.ts` (neu): KyberSwap Earn (`earn-service.kyberswap.com/api/v1/explorer/pools`, 7 Listen,
  `parseKyberPools`, V4-Schlüssel über `/pools?chainId&address` → `parseKyberV4Key`), Merkl (`api.merkl.xyz/v4/
  opportunities`, `parseMerklPools`, Reward-APR, Kampagnenende), GeckoTerminal (`trending_pools` je Netz,
  `GECKO_DEXES`, `parseGeckoPools`, Trend-Markierung), `mergePools` (Zuordnung über Adresse, sonst Paar+Gebühr zu
  DefiLlama; V4 Gebühr unscharf wegen Protokollgebühr), `dexPoolUrl`. Mindest-TVL 100 $ je Quelle.
- `src/pools.ts`: `MAX_APY` 100.000, `GAMBLE_APY` 300, `MAX_FEE` 3 %, `depositable`, `isGamble`, Tag `gamble`,
  `feesPerDay`, Sortierung `earn`, `PoolFilter.ascending`, `dailyPer1000` verdünnt, `poolScore` neu, QuickSwap V3.
- `src/app/pool-finder.ts` neu geschrieben: vier Quellen parallel (Speicher `poolfinder3`), Status je Quelle,
  Merkl-V4 ohne Hook (über KyberSwap nachgeschlagen). `Http.java` `API_HOSTS`: earn-service.kyberswap.com,
  api.merkl.xyz, api.geckoterminal.com, api.paraswap.io, api.gopluslabs.io.
- `src/app/aggregator.ts`: Schnittstelle `SwapAggregator` (`id`, `name`, `supports`, `route(…, decimals)`, `build`),
  `KyberClient` implementiert sie. `src/app/velora.ts` (neu): `VeloraClient` (Velora/ParaSwap, ohne Schlüssel,
  Augustus V6.2 `0x6a00…1068`, nur `swapExactAmountIn`) und `checkVeloraCall` (Token, Betrag, Empfänger, Minimum,
  quotedAmount, keine Partnergebühr, kein Permit). Fixture `test/fixtures/velora-swap.json` (echter Tausch auf
  Base), Test dafür fehlt noch. Andere Aggregatoren geprüft und verworfen: LI.FI (0,25 % Gebühr), Bebop (~1 %), 0x und
  1inch (Schlüssel), OpenOcean/Odos/Magpie/XY (gesperrt). CoW Swap bewusst später (EIP-712-Order, Solver).

Halb fertig (hier weitermachen):
- `src/app/trader.ts`: `prepareSwap` ist neu (fragt direkte Pools und alle Aggregatoren parallel, wählt nach Abzug
  des Gases, `SwapPlan.quotes`, `via: 'pool' | AggregatorId`). Es fehlen die Helfer `cmp(a, b)` (bigint-Vergleich),
  `shortReason(text?)` und `toUnits(value, decimals)` (Zahl → bigint, undefined bei nicht endlich/zu groß);
  `swap()` muss bei `plan.via !== 'pool'` zu `swapViaAggregator`, und der muss den Aggregator über
  `plan.route.aggregator` aus `this.aggregators` nehmen (Texte mit dessen Namen statt „KyberSwap“).
  `PoolTarget.address` und `TraderOptions.v4KeyLookup` sind deklariert, aber in `locateV3`/`locateV4` noch nicht
  benutzt (Plan: Pool an der Adresse lesen, über `adapter.poolOf` gegen die Factory prüfen; V4 über
  `v4.poolKey(id)`, sonst `v4KeyLookup`, Hook muss 0 sein).
- `src/app/ui.ts`: `new Trader(this.wallet, hooks.contracts, [new KyberClient(requester), new VeloraClient(requester)],
  { v4KeyLookup })`; `sortNames` braucht `earn`.

Offen danach: Finder-Oberfläche (Chips inkl. Gambles, sichtbare Sortierung mit auf/ab, Quellen-Abzeichen, Statuszeile,
„Zum Pool“ über `dexPoolUrl`, `address` an `poolInfo`, Schalter „Bot-fähig“ weg), Reiter Positionen/DEXe/Swap
(Tauschen | Bridge), GoPlus-Prüfung für Gamble-Token im Anlegen-Dialog, Tests (Velora, Meta-Auswahl, App-Test mit
Mocks für KyberSwap Earn/Merkl/GeckoTerminal/Velora und neuen Reiternamen, Fork-Test Aggregatoren + Anlegen per
Adresse), README, Release 1.13.0 (versionCode 29).

Verlauf dieser Session: 1.11.0 („Alles was offen ist umsetzen“), 1.11.1 (Rebalance hing im Hintergrund), 1.11.2
(Frage mit Screenshot einer gestakten Aero-Position, volatiles Paar auf Base, ±1,5 %, frisch rebalanced: „Warum keine
Rewards? AERO bleibt 0“), danach „Warnungen beheben“. Dabei hat der Nutzer eine einfarbige Icon-Ebene abgelehnt:
**„Ich will weiter meine Katze haben“** (siehe Stolpersteine).

### Inhalt von 1.11.2 (AERO in der Mindest-Stakezeit)

Ursache (on-chain geprüft): Der Gauge des Pools hat `minStakeBlocks` 1500 (≈ 50 min) und `penaltyRate` 1e6 (100 %).
`CLGauge.earned()` zieht in der Frist die Strafe schon ab und meldet **0**, die App zeigte das als „0 AERO“. Der Pool
ist sehr volatil (Tick bewegt sich 60–150 in 30 min, ±1,5 % ≈ ±150 Ticks), auf dem Gauge viele
`EarlyWithdrawPenalty`-Events. Mit der alten Regel (`penaltyWait`: warten nur, wenn Zeit im Bereich ≥ Restzeit) verfiel
bei kurzlebigen Positionen jedes Mal alles: Auch die neue Position verlässt die Range oft in ihrer eigenen Frist.

- **`src/gauge-rewards.ts`** (neu): `grossRewards` rechnet wie `CLGauge.earned`/`_earned` ohne Strafe:
  `voter.projectedCumulativeRewardShare` − `gauge.lastCumulativeRewardShare` je `pool.stakedLiquidity` auf
  `pool.rewardGrowthGlobalX128`, dann `pool.getRewardGrowthInside(tl, tu, growth)` − `gauge.rewardGrowthInside(id)`
  × Liquidität / 2^128 (uint256 wrappt), Referral-Anteil abgezogen (`factory.referralConfig`). Neue ABI-Einträge in
  `GAUGE_ABI`, `POOL_ABI`, `GAUGE_FACTORY_ABI`, neu `LEAF_VOTER_ABI` (Snapshot `ILeafVoter`). **Auf einem Base-Fork
  geprüft:** nach der Frist exakt gleich `earned()` (12 Positionen), in der Frist z. B. 1,39 und 4,5 AERO bei
  `earned()` 0; nach `anvil_mine` 1500 Blöcken wieder gleich.
- Rebalancer `buildView`: nur in der Frist `grossRewardsOf` (Voter je Gauge gecacht) → `PositionView.rewardsLocked`
  (brutto − earned), `penaltyEndAt` (aus `stakeTiming`: Blockzeit seit dem Staken). `totalValue` zählt die gesperrten
  mit (ein Verfall erscheint als Verlust). Compound: gesperrte Rewards sind nicht „nichts“ (vorher „keine
  AERO-Rewards“ und `lastCompoundAt` neu), er wartet auf das Ende der Frist. Protokoll/Warnungen nennen den Betrag,
  der verfällt (`forfeitText`).
- **Entscheidung** (`penaltyWaitPaysOff`): warten, wenn Zeit im Bereich E ≥ u × Restzeit L. u = Σ X / Σ max(X + D,
  W) über die Zeiten im Bereich X der letzten ≤ 8 automatischen Rebalances (7 Tage, `HistoryEntry.inRange`, über
  `RebalanceState.inRange`), die aktuelle Position und einen Prior X = W (Fenster); D = Wartezeit + 120 s. Ruhiger
  Markt: u ≈ 1 wie bisher; volatil: u klein → wartet eher. Protokoll erklärt das nur, wenn die alte Regel anders
  entschieden hätte.
- UI (`ui.ts`): `stakedRewards`/`lockedNote` → „Offene AERO-Rewards · 1,85 AERO · frei ab ca. 14:35“ (Karte,
  Kurzliste, Summe, Wert, Gesamtguthaben), „Mindest-Stakezeit bis Block … (ca. …)“.
- Tests: `test/gauge-rewards.test.ts` (7), `abi.test.ts` (ILeafVoter); e2e Szenario A: in der Frist `earned()` 0,
  `rewardsLocked` > 0, ausgezahlt ≥ angezeigt; App-Test: Karte zeigt „AERO · frei ab“ nach dem Rebalance.

### Tests für 1.11.2

- `npm test` (182), `tsc`, `npm run e2e` (A–I, S, T, L, 44 ✔), `npm run test:app` (86 ✔, Screenshot
  `4b-gesperrte-rewards.png`), `assembleRelease`/`lintRelease`, Zertifikat geprüft. Base-Fork-Vergleich mit `earned()`
  (Skript danach gelöscht). Nicht am Gerät geprüft.

### Nach 1.11.2 auf main (Commit efb8a22, ohne neue Version)

Auftrag „Warnungen beheben“: `lintRelease` meldet **0 Warnungen**, `javac -Xlint:all` ebenfalls 0. So halten.

- `Logos.java`: `toLowerCase(Locale.ROOT)` (MIME-Typ) und `String.format(Locale.ROOT, "%02x", …)`.
- `AppLock.java`: kein `@TargetApi` mehr (`setDeviceCredentialAllowed` prüft `SDK_INT >= 29` selbst);
  `createConfirmDeviceCredentialIntent` (Android 8/9) im Helfer `confirmCredentialIntent` mit
  `@SuppressWarnings("deprecation")`.
- `Updater.UpdateError`: `serialVersionUID`.
- `MonochromeLauncherIcon`: per `tools:ignore` in `mipmap-anydpi/ic_launcher.xml`, **keine** monochrome Ebene
  (eine Katzen-Silhouette war kurz drin und ist auf Wunsch des Nutzers wieder raus, nie released).
- Geprüft: `assembleRelease`/`lintRelease` mit `-Xlint:all` (Init-Skript `xlint.gradle`, siehe „Umgebung
  einrichten“). Die übrigen Tests nicht erneut (nur Java-Code ohne Verhaltensänderung).

### Pharaoh V3 (Release 1.12.0)

Auftrag „Weiter mit der Übergabe“: Punkt 3 der Liste „Offen, in dieser Reihenfolge“ (weitere DEXe), zuerst Pharaoh
V3 (Avalanche, größter Kandidat bei DefiLlama, 11 Mio. $). Adressen aus `github.com/PharaohExchange/pharaoh-docs-main`
(`src/app/pages/contract-addresses/page.md`), alles on-chain geprüft:

- Position-Manager `0x0B44…4F39`, SwapRouter `0xc8B8…915c`, QuoterV2 `0xB729…2138`, Pool-Deployer `0x6a41…66f9`
  (`RamsesV3Factory()` → Factory `0xAE6E…7D0d`), Voter `0x922b…2Aa7`, PHAR `0x13A4…28E7`, xPHAR `0xE816…6B9A`.
- Ramses-V3-Fork: Pools nach **Tick-Spacing** (`getPool(a, b, tickSpacing)`, freigeschaltet laut
  `tickSpacingInitialFee` > 0: 1, 5, 10, 50, 100, 200), **dynamische Gebühr** (`fee()`, z. B. 700 = 0,07 %).
  `positions` mit 10 Feldern (ohne nonce/operator, mit tickSpacing), `mint` mit 11 Feldern (wie Aero ohne
  sqrtPriceX96). Router und QuoterV2 mit Aeros Strukturen (`exactInputSingle` mit tickSpacing und deadline,
  `quoteExactInputSingle((tokenIn, tokenOut, amountIn, tickSpacing, sqrtPriceLimitX96))` mit Preis danach).
- **Kein `factory()`** an Position-Manager und Router: `adapter.factoryOf` (über `deployer()` →
  `RamsesV3Factory()`); überall `factoryOf(adapter, npm, provider)` aus `dex-adapter.ts` statt `npm.factory()`
  (Rebalancer, Engine, Trader, Wallet-Preise).
- **Rewards ohne Staken:** Das Gauge (`voter.gaugeForPool(pool)`, Voter aus `factory.voter()`) zahlt PHAR an die
  Position; `gauge.earned(token, tokenId)`, abholen mit `NPM.getReward(tokenId, [PHAR])` durch den Besitzer.
  `DexAdapter.positionRewards`, `DexInfo.positionRewards` („PHAR“), `DexContracts.rewardToken`. Rebalancer:
  `claimCall` hängt `getReward` an den Multicall von withdraw (Rebalance) bzw. collect (Compound, dann ebenfalls
  Multicall), `takeRewards` (gemeinsam mit dem Entstaken bei Aero) bucht PHAR als `rewardAmount` → `swapReward`.
  Ansicht: `PositionView.positionRewards`, `rewards` aus `earned`; Karte, Kurzliste, Summe, Wert und Gesamtguthaben
  zählen Gebühren **und** PHAR (`earnsRewards` in `ui.ts`). Compound zählt PHAR mit (Wert und „nichts zu tun“).
  APR an der Position nur Gebühren (fast 0, Gebühren gehen an die Voter) mit Hinweis auf den Pool-Finder.
- `rewardRoute` überspringt Pools ohne aktive Liquidität (`liquidity()` 0) und warnt bei abgelehnten Kandidaten
  nicht mehr („Quoter nicht verfügbar“). Gefunden auf dem Fork: Von den PHAR-Pools hat nur PHAR/WAVAX CL5
  Liquidität, die leeren lassen den Quoter alle Ticks durchwandern (am echten Netz „Unexpected error“ bzw. ohne
  Revert-Daten, auf dem Fork tausende Speicherzugriffe → Zeitüberschreitung). Gilt auch für AERO.
- `keyedByTickSpacing(dex)` (`dexes.ts`): Aero und Pharaoh (`keyLabel` „CL10“, Trader `locateV3`, `fork-anlegen`).
  `DexAdapter.dynamicFee` (Algebra, Pharaoh) statt `onePoolPerPair` für die Anzeige der Gebühr.
- Pool-Finder: `pharaoh-v3` in `BOT_SLUGS`. DefiLlamas `poolMeta` „CL 0.08%“ nennt nur die Gebühr: `poolKeyOf` liest
  „CL 0“ nicht mehr als Tick-Spacing; `findPool` ordnet eine Pharaoh-Position nur zu, wenn das Paar genau einen
  Pharaoh-Pool im Finder hat. „Im Bot anlegen“ aus dem Finder nimmt den Pool des Paars mit der meisten Liquidität.
- Browser mit Wallet: `www.phar.gg`, `phar.gg` (`BrowserPane.java`, `browser-wallet.ts`). Logo über DefiLlama
  (`pharaoh-exchange`). Wallet-Preise auf Avalanche auch aus Pharaoh-Pools. Rechner-Bot `DEX=pharaoh-v3`.
- Texte: Schritt „Rewards tauschen“ (vorher „AERO-Rewards tauschen“), „PHAR getauscht“, Startzeile „dynamische
  Gebühr (gerade …)“.
- Gradle-Wrapper 8.14.3 → **8.14.9** (Lint meldete `AndroidGradlePluginVersion`; Prüfsumme der Distribution
  geprüft, Build damit grün). In der Sandbox liegt nur `/opt/gradle-8.14.3`; 8.14.9 lässt sich von
  services.gradle.org laden (`gradle-8.14.9-bin.zip`, ins Scratchpad entpacken).

Tests (alle grün): `npm test` (183, neu: Pharaoh im `dex-adapter.test.ts`, phar.gg im `browser-wallet.test.ts`),
`tsc`, `npm run e2e` (A–I, S, T, L), `e2e:uniswap`, `e2e:pancake`, `e2e:sushi` (U1–U4), `e2e:uniswap-v4` (V1–V6),
`npm run test:app`, `assembleRelease`/`lintRelease` mit `-Xlint:all` (0 Lint-Hinweise, 0 javac-Warnungen); für
1.12.0 signiert, Zertifikat geprüft, `e2e` und `test:app` auf dem Endstand erneut grün. **Neu `npm run e2e:pharaoh-fork`** (Avalanche-Fork, Port 8554, echte Verträge): enge
Position im WAVAX/USDC-Pool CL10, eine Stunde `evm_increaseTime` → ~400 PHAR offen, großer Verkauf schiebt den Preis
raus, der Bot zieht ab und holt die PHAR in **einer** Transaktion, tauscht sie (PHAR/WAVAX CL5), legt neu an; geprüft:
`earned` der alten Position 0, kein PHAR im Wallet, Rest = Wallet-Änderung. `FORK_CHAIN=43114 npm run fork:anlegen`
mit Pharaoh (300 USDC, Rest 0,11 USDC; `swapIn` 160, sonst reicht das USDC nicht für beide DEXe). Fork-Hinweis:
publicnode und `api.avax.network` antworten mal mit Zeitüberschreitung bzw. Cloudflare-Seite; neu starten hilft.
Nicht am Gerät und nicht mit einer echten Position geprüft. Pharaoh-ABIs stehen nicht im ABI-Snapshot (keine
Kompilate); Selektoren gegen den Bytecode geprüft (`mint` 0x6d70c415, `getReward` 0xf5f8d365, Router 0xa026383e).

### Offen nach 1.13.0

- **1.13.0 am Handy prüfen** (nur der Nutzer): eine Blackhole- oder Thena-Position anlegen (Pool-Finder, „Im Bot
  anlegen“, oder auf blackhole.xyz/thena.fi), Karte zeigt „In der Farm“ und offene BLACK/THE, Schalter „Aus der
  Farm“/„In die Farm“, ein Rebalance holt sie aus der Farm, tauscht die Rewards und bringt die neue Position wieder
  hinein. BLACK ist gerade sehr wenig wert (~0,13 Cent), der Ertrag in Dollar ist entsprechend klein.
- Farming weiter (optional): Zwei-Schritt-Routen für den Reward-Tausch, Bonus-Rewards im APR, Thenas Pools ohne Farm
  (eigener Deployer), weitere Algebra-Integral-DEXe.

Aus 1.12.0 und davor:

0. **Am Handy prüfen (nur der Nutzer):** Karte zeigt nach einem Rebalance „frei ab …“ statt 0 AERO; Protokoll auf
   „Mindest-Stakezeit … Warten kostet weniger“ bzw. „verfallen beim Rebalance (ca. … AERO)“ achten. Dem Nutzer wurde
   eine breitere Range für das volatile Paar empfohlen (±3 % oder mehr; ±1,5 % hält dort oft keine 50 min).
1. Aus 1.11.1: Rebalance mit gesperrtem Bildschirm; Protokoll auf „Prüflauf kam seit … nicht weiter“ und „pausiert
   bis …“ achten; ein Protokoll eines Hängers auswerten.
2. **1.12.0 am Handy prüfen** (nur der Nutzer, Release ist draußen): Pharaoh-Position anlegen (Pool-Finder oder phar.gg), Karte zeigt „Offene
   Gebühren und PHAR-Rewards“, Rebalance holt die PHAR ab („PHAR-Rewards erhalten“, „PHAR getauscht“).
3. Weiter mit der Liste „Offen, in dieser Reihenfolge“ (unter 1.11.0); Pharaoh aus Punkt 3 ist erledigt, Blackhole
   CLMM und Thena Integral sind mit 1.13.0 erledigt.
4. Pharaoh weiter (optional): APR der PHAR-Rewards an der Position messen (heute nur Gebühren, Hinweis auf den
   Pool-Finder); andere Reward-Token des Gauges (xPHAR, Anreize in WAVAX/USDC/sAVAX …) abholen; den Pool im Finder
   über die Adresse zuordnen statt nur über das Paar.

### Blackhole CLMM und Thena Integral (Release 1.13.0)

Auftrag „Weiter“ (Punkt 3 der Liste unter 1.11.0), dann „App Update bauen“ (Ziel: Release **1.13.0**, versionCode
29) und „Alles sofort sichern und Übergabe aktualisieren“. Altes Aerodrome/Velodrome Slipstream verworfen: Die Gauges der
alten Verträge sind tot (`isAlive` false, `periodFinish` 22.10.2026, `unstakedFee` 0, nur ~4 % Gebühren-APR).
Nach Ertrag der LPs (TVL × APY bei DefiLlama) kommen auf den Chains der App zuerst **Blackhole CLMM** (Avalanche,
BLACK-Rewards, z. B. WAVAX/USDC CL200 mit ~260 Tsd. $ TVL) und **Thena Integral** (BSC, THE-Rewards). Beide laufen
auf **Algebra Integral 1.2** mit **Eternal Farming**.

**Umgesetzt** (Commits 789a6d4 und folgende, Release 1.13.0):

- `src/dexes.ts`: `blackhole-clmm` (Avalanche) und `thena-integral` (BSC), `DexInfo.farming` (Symbol „BLACK“/„THE“),
  `DexContracts.bonusRewardToken` (Thena: WBNB), `farmingDex(dex)`. Blackhole in `keyedByTickSpacing` (CL1/CL50/
  CL200), Thena in `onePoolPerPair`. `BOT_DEX_IDS` = alle DEXe. `DexInfo.gauges` ist true (Oberfläche: Schalter „In
  die Farm“), `adapter.gauges` false (keine Aero-Gauge-Logik im Rebalancer).
- `src/dex-adapter.ts`: `algebraIntegralAdapter` (`BLACKHOLE_ADAPTER` mit den Deployern je Tick-Spacing,
  `THENA_ADAPTER` mit Standard-Pools), `integralPool` (globalState → slot0, `fee()` dynamisch, sonst `lastFee`), Mint,
  Router und Quoter mit Deployer, Quote mit Preis danach. Eine Position mit unbekanntem Deployer (Schlüssel
  `UNKNOWN_KEY` −1, Pool 0) → ConfigError „Pool mit eigenem Deployer“; die Engine überspringt sie bei der Suche.
- **`src/algebra-farming.ts`** (neu): `AlgebraFarming.connect` (über `farmingCenter()` des NPM; 0 → kein Farming),
  `isFarmed`, `farmedKey`, `activeFarm` (10 min Cache, `forget`), Key über `incentiveKeys(pool)` (Blackhole) bzw.
  Nonces durchprobieren (Thena, je 100 gebündelt, neueste zuerst), `earned` = `getRewardInfo` + `rewards(owner)`,
  `rates`, `exitData`/`collectData` (Multicall am Farming-Center mit `claimReward(token, to, 0)`), dazu
  `approveForFarmingData`, `enterFarmingData`, `claimTokens`, `feesToVoters` (communityFee ≥ 1000).
- Rebalancer: gestaked = in der Farm. Schritt unstake = `unfarm` (Rebalance: exitFarming + claim; Compound einer
  gefarmten Position: collectRewards + claim, sie bleibt in der Farm, increase geht dort), stake = `enterFarm`
  (approveForFarming falls nötig, dann enterFarming; ohne Farm oder schmaler als `minimalPositionWidth`: Warnung,
  Position bleibt ungefarmt). Rewards über `takeRewards` → `swapReward`. Schrittnamen „aus der Farm holen“/„in die
  Farm bringen“, Texte mit dem Symbol (`rewardSymbol()`), `PositionView.farming`. APR (`farmRates`): Rewards aus dem
  virtuellen Pool (`rewardRates`, `currentLiquidity`), Gebühren 0 % bei „alles an die Voter“ (Hinweis), sonst
  gemessen; gefarmte Positionen zählen Rewards + Gebühren. Keine Mindest-Stakezeit (`penaltyWindow` undefined).
- Trader („Position anlegen“): `farmOf` (aktive Farm, `feesToVoters`), Hinweis bei zu schmaler Range, nach dem Mint
  approveForFarming + enterFarming („In die Farm bringen …“). Oberfläche (`ui.ts`): Schalter „In die Farm“/„Aus der
  Farm“, „In der Farm“, Gebühr dynamisch, Texte im Reiter DEXe, Dialog „In die Farm (BLACK-Rewards)“, Werte und
  offene Erträge zählen Gebühren mit.
- Pool-Finder (`pools.ts`): beide in `BOT_SLUGS`, Thena nur mit `apyReward` > 0 (die Farm-Pools), `poolMeta` „CL -
  200“ → Tick-Spacing. Wallet-Preise auch aus beiden DEXen, Logos über DefiLlama (`blackhole`, `thena`), Browser mit
  Wallet für blackhole.xyz, www.blackhole.xyz, thena.fi, www.thena.fi (`BrowserPane.java`, `browser-wallet.ts`;
  geprüft: die App läuft direkt auf blackhole.xyz, www.thena.fi leitet auf thena.fi um). Rechner-Bot
  `DEX=blackhole-clmm|thena-integral`.

**Geprüft (alle grün):**

- `npm test` (189), `tsc`.
- ABIs gegen die npm-Kompilate (`@cryptoalgebra/integral-periphery` 1.2.5, `integral-core` 1.2.10,
  `integral-farming` 1.2.5; Skript danach gelöscht). Einzige Abweichung `collectRewards`: Das Kompilat gibt drei Werte
  zurück, die laufenden Verträge auf Avalanche und BSC zwei (per `eth_call` geprüft), wie im Code.
- **Neu `npm run e2e:integral-fork`** (Port 8555, echte Verträge): Blackhole (Standard bzw. `FORK_CHAIN=43114`,
  WAVAX/USDC CL200) und Thena (`FORK_CHAIN=56`, USDT/WBNB). Eine Position kommt in die echte Farm, nach einer Stunde
  sind Rewards offen, ein Verkauf mit Grenzpreis schiebt den Preis raus. Der Bot holt die Position aus der Farm und
  die Rewards in einer Transaktion, tauscht sie, legt neu an und bringt die Position wieder in die Farm. Danach
  Beobachten: APR-Zeile mit Reward-APR > 0 und Gebühren 0 %. Dann eine weitere Stunde und Auto-Compound
  (`AUTO_COMPOUND_STUNDEN` 0.001): Die Rewards werden abgeholt, ohne die Farm zu verlassen (Blackhole: 2.753 BLACK),
  getauscht und in dieselbe Position eingezahlt (Liquidität +1,8 %); sie bleibt in der Farm. Die späteren Läufe
  starten mit der ersten `POSITION_ID`: Eine neue setzt den Zustand zurück, wie eine geänderte `.env`. Scheitert ein
  Lauf an „anvil startet nicht“, hat das öffentliche RPC zu langsam geantwortet; dann neu starten.
- `FORK_CHAIN=43114 FORK_DEAL=1 FORK_DEXES=blackhole-clmm npm run fork:anlegen`: Der Trader legt 300 USDC an und
  bringt sie in die Farm (Rest ≈ 0).

- `FORK_CHAIN=56 npm run fork:anlegen` mit Thena (`FORK_DEXES=thena-integral`): 3 BNB → USDT, Position mit 300 USDT
  (USDT/WBNB, ±5 %) in der Farm, Rest ≈ 0,09 USDT.
- Für das Release: `npm run e2e` (Aero, A–I, S, T, L), `npm run test:app` (86 ✔), `assembleRelease`/`lintRelease` mit
  `-Xlint:all` (0 Lint-Hinweise, 0 javac-Warnungen), signiert, Zertifikat geprüft. README mit Abschnitt „Blackhole
  CLMM und Thena Integral“. Nicht am Gerät geprüft. Der Compound-Teil des Fork-Tests ist für beide grün (Thena: 25,4
  THE abgeholt, Liquidität +0,26 %, Position bleibt in der Farm).

**Beobachtungen und spätere Punkte:**

- BLACK ist gerade sehr billig (~0,13 Cent; 152 BLACK ≈ 0,20 $). Die Tausche über BLACK/WAVAX und BLACK/USDC CL200
  liefern dasselbe. Die Thena-Farm USDT/WBNB ist klein (~19 Tsd. $ TVL).
- Der Reward-Tausch kennt nur direkte Pools. Ohne Pool vom Reward zu token0/token1 bleiben die Rewards im Wallet (wie
  bei Aero); Zwei-Schritt-Routen fehlen.
- Thenas „Gebühren-Pools“ (eigener, unbekannter Deployer) und Bonus-Rewards im APR (heute Rate 0) fehlen.
- Pools mit dem Stablecoin als token0 zeigt der Bot als „WBNB je USDT“, wie bei allen DEXen bisher.

**Recherche** (on-chain geprüft):

- **Gemeinsam (Algebra Integral 1.2):** `positions()` hat 12 Felder (mit `deployer` nach token1), `mint` mit
  `deployer` (Selektor 0xfe3f3be7), Router `exactInputSingle((tokenIn, tokenOut, deployer, recipient, deadline,
  amountIn, amountOutMinimum, limitSqrtPrice))` (0x1679c792), QuoterV2 `quoteExactInputSingle((tokenIn, tokenOut,
  deployer, amountIn, limitSqrtPrice))` (0xe94764c4) → `(amountOut, amountIn, sqrtPriceX96After, ticksCrossed,
  gasEstimate, fee)`. Pool: `globalState()` → `(price, tick, lastFee, pluginConfig, communityFee, unlocked)`, `fee()`
  (dynamisch), `plugin()`, `totalFeeGrowth0Token/1Token`. Factory: `poolByPair(a, b)` (Standard-Pools, Deployer 0)
  und `customPoolByPair(deployer, a, b)`.
- **Gebühren:** `communityFee` 1000 = **100 % an die Voter** bei Blackhole und den Farm-Pools von Thena
  (`totalFeeGrowth` steigt nicht). Positionen verdienen dort **nur über Farming**, ungestaked nichts.
- **Farming (Position bleibt im Wallet):** NPM `farmingCenter()`, `tokenFarmedIn(id)` (= FarmingCenter, wenn
  gefarmt), `farmingApprovals(id)`, `approveForFarming(id, true, farmingCenter)`. FarmingCenter (ist `Multicall`):
  `enterFarming(key, id)`/`exitFarming(key, id)`/`collectRewards(key, id)` (Besitzer oder freigegeben),
  `claimReward(token, to, 0)` (0 = alles, geprüft im Quelltext von AlgebraEternalFarming), `deposits(id)` →
  incentiveId, `incentiveKeys(incentiveId)` → Key. Key = `(rewardToken, bonusRewardToken, pool, nonce)`, incentiveId
  = keccak256(abi.encode(Key)). EternalFarming: `getRewardInfo(key, id)` (offen seit dem letzten Abholen),
  `rewards(owner, token)` (abgeholt, nicht ausgezahlt), `incentives(id)` → `(totalReward, bonusReward,
  virtualPoolAddress, minimalPositionWidth, deactivated, pluginAddress)`, `numOfIncentives()`. Aktive Farm eines
  Pools: `plugin().incentive()` = virtueller Pool (`rewardRates()`, `currentLiquidity()`, Reserven). Ändert der NPM
  die Liquidität einer gefarmten Position (increase/decrease), verlässt und betritt das FarmingCenter die Farm selbst
  (`applyLiquidityDelta`, Rewards landen in `rewards(owner)`); bei Liquidität 0 verlässt es die Farm ganz.
- **Ablauf im Bot (so umgesetzt):** gestaked = gefarmt. Entstaken = `FarmingCenter.multicall([exitFarming, claimReward…])`,
  Compound mit Farm = `multicall([collectRewards, claimReward…])` ohne Verlassen (increase geht in der Farm),
  Staken = `approveForFarming` + `enterFarming` (zwei Transaktionen, NFT bleibt im Wallet). APR aus
  `rewardRates`/`currentLiquidity` des virtuellen Pools.
- **Blackhole CLMM (Avalanche 43114):** Factory `0x512eb749541B7cf294be882D636218c84a5e9E5F`, Pool-Deployer
  `0x9B2441037E286d5Bf9456a3BE7b5273fe28DbA1e`, NPM `0x3fED017EC0f5517Cdf2E8a9a4156c64d74252146` (WNative WAVAX),
  SwapRouter `0xaBfc48e8BED7b26762745f3139555F320119709d`, QuoterV2 `0x3e182bcf14Be6142b9217847ec1112e3c39Eb689`
  (aus `quoterV2()` des RouterV2 `0xb603…37d7`), FarmingCenter `0xa47Ad2C95FaE476a73b85A355A5855aDb4b3A449`,
  EternalFarming `0x01A8A00A6fC8106B94f84aAbAef689Fd0D77271A`, BLACK `0xcd94a87696FAC69Edae3a70fE5725307Ae1c43f6`.
  Keine Standard-Pools (`poolByPair` 0): alle Pools über eigene Deployer je Tick-Spacing (`CustomPoolDeployer`):
  CL200 `0x5D433A94A4a2aA8f9AA34D8D15692Dc2E9960584`, CL50 `0x58b05074D52D1a84D8FfDAddA3c1b652e8C56994`, CL1
  `0xDcFccf2e8c4EfBba9127B80eAc76c5A122125d29` (DefiLlama zeigt nur „CL - 1“ und „CL - 200“). Key = (BLACK, BLACK,
  Pool, Nonce); Blackholes EternalFarming hat zusätzlich `incentiveKeys(pool)` → Key des Pools. `minimalPositionWidth`
  200 bei CL200. GaugeCL (`GaugeManager 0x59aa…CBf6`.`gauges(pool)`) macht beim `deposit` nur `approveForFarming` +
  `enterFarming`; `getReward` dort ist nur für die Verteilung.
- **Thena Integral (BSC 56):** Factory `0x30055F87716d3DFD0E5198C27024481099fB4A98`, Pool-Deployer
  `0x06852dC9D6E44782Dd02994C368feBc4dC1b8a17`, NPM `0x643B68Bf3f855B8475C0A700b6D1020bfc21d02e` (WNative WBNB),
  QuoterV2 `0x71af3B059B1dAa81eE65529bca82779EDfC3916d`, SwapRouter `0x76689a9Be4759F9cEcb5a1d86d4f371b6DB4C7a6`
  (deren WNativeToken ist `0x9437…3848`, nicht WBNB: nur für native Tausche wichtig), FarmingCenter
  `0x7aCb047d8040590eB12439AB71EdAE81aDc5D2BA`, EternalFarming `0x6F866dFb4eC07864807217c48E4Ff58b137C15a7`, THE
  `0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11`. Farm-Pools sind Standard-Pools (eine je Paar, Key 0), Key =
  (THE, **WBNB**, Pool, Nonce), `minimalPositionWidth` 1. Thenas EternalFarming hat **kein** `incentiveKeys(pool)`:
  Key einer gefarmten Position über `FarmingCenter.deposits`/`incentiveKeys`, sonst Nonce 0 … `numOfIncentives` (100)
  durchprobieren, bis `incentives(id).virtualPoolAddress` = `plugin().incentive()`. Die „Gebühren-Pools“ bei DefiLlama
  (mit `apyBase`, ohne `apyReward`, z. B. BTCB/WBNB `0xd1d3…f91a`) haben einen eigenen, unbekannten Deployer
  (`communityFee` 120, Tick-Spacing 60, Liquidität meist von einem ALM-Vertrag): vorerst nicht für den Bot.
- Recherche-Hilfen (nicht im Repo): Quellen code-423n4/2025-05-blackhole (GaugeCL, GaugeManager, CustomPoolDeployer),
  cryptoalgebra/Algebra `src/farming` (FarmingCenter, AlgebraEternalFarming), DefiLlama yield-server
  (`blackhole-clmm`, `thena-integral`). BSC-`eth_getLogs` geht über die öffentlichen RPCs nicht (publicnode will einen
  Token, bsc-dataseed hat kein getLogs), Avalanche-publicnode höchstens 50.000 Blöcke je Abfrage.

### Inhalt von 1.11.1 (Hintergrund)

Gefundene Ursachen (alle im Hintergrundablauf, nicht im Rebalance-Kern):

- **Wakelock 12 min fest** (`NativeBridge.cycleBegin`): Ein längerer Lauf schlief mitten im Rebalance ein. Der
  Rückfall-Weckruf (15 min) und `AlarmReceiver` riefen `WakeLocks.acquireCycle(60 s)` auf **demselben** nicht
  gezählten Wakelock auf: Das setzte die Restzeit eines laufenden Laufs auf eine Minute. Der Lauf kam danach nur
  noch eine Minute je Weckruf (alle 5 min) voran.
- **Der hängende Lauf blockierte alles:** `CycleDriver.trigger()` setzt bei laufendem Lauf nur `again`, jeder Weckruf
  und das Öffnen der App (`checkNow` bei `busy`) verpufften. Hing ein Promise, half nur ein Neustart des Prozesses
  („manchmal passiert nichts“). Der zweite Durchgang über `again` lief zudem ohne `host.begin()`.
- **Timer der Seite im Hintergrund gedrosselt:** Die WebView drosselt `setTimeout` einer nicht sichtbaren Seite
  (bis zu einer Minute je Wartezeit). Jede Wartezeit des Bots (Wiederholung, Quittung, `caughtUp`) wurde lang; das
  verlängert Läufe und macht Fehlschläge wahrscheinlicher (Preis zwischen Quote und Senden weitergelaufen →
  Fehlerpausen 5/15/30/60 min, zusammen ≈ 2 h).
- `PostRpcProvider.flush`: Warf `sendBatch` unerwartet, blieben die Aufrufe des Bündels für immer offen.

Änderungen:

- **`CycleWatch.java`** (neu): `begin` (Wakelock `HOLD_MS` 5 min), `beat` (jede Anfrage `httpPost`/`httpRequest`,
  jeder Timer, jedes `storageSet` verlängert, höchstens alle 30 s neu), `end`, `stuck()` (kein Lebenszeichen seit
  `STALL_MS` 5 min oder Lauf länger als `MAX_MS` 45 min), `nextLookSeconds()` (Weckruf kurz nach dem Zeitpunkt, an
  dem der Lauf als hängend gälte). `WakeLocks` hat getrennte Sperren `aerobot:pruefung` (Lauf) und `aerobot:weckruf`
  (60 s vom Weckruf bis zum Start der Seite).
- **`AlarmReceiver`:** hängt der Lauf → `EngineHost.restartPage(Grund)` (WebView zerstören, neu laden, an die
  Activity hängen, falls sichtbar; Seite ganz unten im Frame, Index 0); läuft er noch → nur Weckruf neu planen,
  kein `onAlarm`; sonst wie bisher. `EngineHost.onResume` prüft ebenfalls `stuck()`. Die neue Seite liest
  `takeRestartNote()` und schreibt „… Die App hat die Seite des Bots neu gestartet; ein offener Rebalance geht vom
  gespeicherten Stand aus weiter.“ ins Protokoll (Warnung). Der Rebalancer speichert jeden Schritt vor dem Senden,
  ein Neustart ist wie ein Absturz sicher.
- **Timer des Handys:** `src/timers.ts` (`sleep`, `useDelay`); alle Wartezeiten in `rebalancer.ts`, `chain.ts`
  (`waitForBlock`, `waitForReceipt`), `platform.ts`, `tx.ts`, `wallet-home.ts`, `browser-wallet.ts`, `bridge.ts`
  nutzen `sleep`. In der App setzt `main.ts` `useDelay(platform.delay)`: `NativeBridge.timer(id, ms)` →
  `Handler.postDelayed` → `window.__aeroTimer(id)`, zusammen mit dem eigenen `setTimeout` (was zuerst kommt). Der
  Rechner-Bot nimmt den normalen Timer.
- `CycleDriver` ruft `host.begin()` vor **jedem** Durchgang. `PostRpcProvider.flush` lehnt bei einem Fehler von
  `sendBatch` alle Aufrufe des Bündels ab.
- Tests: `test/background.test.ts` (Timer des Handys gewinnt, Rückfall auf den Seiten-Timer, alte App ohne `timer`,
  `useDelay`, Neustart-Hinweis einmal, `begin` je Durchgang), `test/multicall.test.ts` (Bündel antwortet auch bei
  einem Fehler; mit dem alten Code hängt der Test). App-Test: `fakeNative.timer`/`takeRestartNote`, geprüft: Hinweis
  im Protokoll, Warten der Bridge über den Timer des Handys.

### Tests für 1.11.1

- `npm test` (174), `tsc`, `npm run test:app` (grün), `e2e:uniswap`, `e2e` (Aero), `assembleRelease`/`lintRelease`,
  Zertifikat geprüft. **Nicht am Gerät geprüft**: Wakelock, Weckrufe und Neustart der Seite laufen nur auf Android.

### Inhalt von 1.11.0

1.11.0 (versionCode 25), Auftrag „Alles was offen ist umsetzen“ (Liste von 1.10.0). DefiLlama-Anbindung ohne Antwort
des Nutzers auf die Rückfrage in allen drei Deutungen umgesetzt (Verlauf, defillama.com/LlamaSwap mit Wallet, Links).

- **Schutz vor zu dünnen Pools im Rebalancer** (`src/rebalancer.ts` `limitSwap`, nach dem Zentrieren in
  `stepSwap`): bewertet den Tausch mit `sqrtPriceX96After` des Quoters. `deposited` = Liquidität der Beträge nach
  dem Tausch zum Preis danach, bewertet zum Preis davor (`amountsForLiquidity` am alten sqrtP; Arbitrage holt den
  Preis zurück), 0 wenn der Preis danach außerhalb der Range liegt. Ab `MIN_RANGE_SHARE` 0,9 bleibt der Tausch,
  sonst goldener Schnitt (8 Quotes) über [0, max(Tausch, `estimateSwap` ohne Preiswirkung)], gedeckelt aufs Budget.
  Meldung einmal je Rebalance (`rb.thinPool`): „Der Pool ist zu dünn für den ganzen Tausch …“, sonst nur Protokoll
  „Tausch an die Liquidität des Pools angepasst“. `rangeShare` liegt jetzt in `src/math.ts`. Szenario **U4** in
  `e2e/uniswap-test.ts` (auch Pancake/Sushi): dünner Pool, Preis +800 Ticks; alt (MIN_RANGE_SHARE 0): drei Tausche,
  zwei Neuplanungen, Preis +31 %; neu: ein Tausch, 0,6 % Verlust, 98,8 % in der Position.
- **DefiLlama:** `src/app/apy-chart.ts` (`parseHistory`, `historyStats`, `historyView`: Umschalter 30 T/90 T/1 J/
  Alles, zwei SVG-Kurven APY und TVL, Fadenkreuz mit Ablesewert; Klasse `apy-history`, weil `.history` belegt ist;
  kein `.at()`, das lehnt `build-web.mjs` ab), `PoolDetailsClient.history(id)` (`yields.llama.fi/chart/<id>`, 3 h
  Cache). Knopf „Verlauf“ an Pools (`.pool-history`) und Vaults (`.vault-history`), Dialog mit „Auf DefiLlama“.
  Karte „DefiLlama“ (`.llama-card`: Yields, LlamaSwap). `defillama.com` und `swap.defillama.com` bekommen die
  Wallet (`isWalletOrigin`, `BrowserPane.java`).
- **Relay:** `bridge-ui.ts` `relayKeyNotice` (ab 9.1.2027 gedrosselt, ab 23.2.2027 nur mit Schlüssel), Karte mit
  „Schlüssel eintragen“; `relayMessage` erklärt 410 und 429.
- **Besserer Pool auf anderen Chains:** `pools.ts` `assetPair`/`SAME_ASSET` (WETH=ETH, USDC.e=USDC, cbBTC=WBTC …),
  `betterPoolElsewhere` (Bot-fähig, ≥ 1,5× und +10 Punkte, ab 1 Mio. $ TVL), Knopf „Zur Bridge“.
- **Algebra** (`src/dex-adapter.ts` `algebraAdapter`, ABIs `ALGEBRA_*` in `abis.ts`): `onePoolPerPair` (Schlüssel
  immer 0, `keyLabel` „dyn. Gebühr“, `findPool` ohne Gebührenvergleich), `poolOf` (`poolByPair`), `pool` (Schicht mit
  den Namen eines V3-Pools: `globalState` → `slot0`/`fee`, `totalFeeGrowth*` → `feeGrowthGlobal*`), Mint ohne
  `fee`, Router `exactInputSingle` mit `deadline` und `limitSqrtPrice`, Quoter `(amountOut, fee)` ohne Preis danach:
  zweite Quote für 0,1 % mehr, `marginalPriceAfter` aus `uniswap-v4.ts` (`MARGINAL_PART` exportiert). **Alle
  Pool-/Factory-Zugriffe** in Rebalancer, Trader, Engine, Wallet und `PriceOracle` laufen jetzt über
  `adapter.poolOf`/`adapter.pool` (`FactorySource.dex`); der `FeeGrowthReader` des Rebalancers liest über den
  Adapter. Verträge on-chain geprüft (NPM, Router, Quoter melden dieselbe Factory): QuickSwap V3 Factory
  `0x411b…3A28`, Camelot V3 Factory `0x1a3c…d35B` (Adressen in `dexes.ts`). Camelot: `globalState` hat zwei
  Gebühren (je Richtung), gelesen wird die erste. DefiLlama führt nur `camelot-v3` (QuickSwap V3 fehlt dort,
  `quickswap-dex` sind V2-Pools) → `BOT_SLUGS` nur Camelot. Browser mit Wallet: quickswap.exchange,
  app.camelot.exchange. Anzeige „dynamische Gebühr (gerade x %)“ (`PositionView.dynamicFee`).
- **Uniswap V4 mit Hooks** (`uniswap-v4.ts` `hookProblem`): Ein Hook ohne die vier „returns delta“-Bits (niedrigste
  4 Bits der Adresse) kann Beträge nicht ändern, nur ablehnen → der Bot verwaltet den Pool (Rebalance bleibt im Pool
  mit Hook, Protokoll „Hook … ohne Rechte an den Beträgen“); mit Delta-Rechten `ConfigError`. Die Engine findet solche
  Positionen. Neue Positionen aus dem Pool-Finder bleiben ohne Hook (DefiLlama nennt die Hook-Adresse nicht).
- **Rechner-Bot:** ohne `MAX_GASPREIS_GWEI` die Grenze der App je Chain (`chainInfo().maxGasGwei`, Polygon 500).
  Vorher 1 gwei überall: auf Polygon hätte der Bot nie gehandelt.
- `e2e/Mocks.sol` `MockVault`: `setLock`, `authority()`/`REDEMPTION_DELAY_IN_SECONDS()`, `AccountIsLocked`.

### Tests für 1.11.0 (alle grün)

- `npm test` (168), `tsc`, `npm run e2e` (A–I, S, T, L), `e2e:uniswap`, `e2e:pancake`, `e2e:sushi` (je U1–U4),
  `e2e:uniswap-v4` (V1–V6, neu V6: Hook `0x…0ac0` per `anvil_setCode` mit Code, der den Selektor und Nullen
  zurückgibt; `0x…0ac4` abgelehnt), `npm run test:app` (Verlauf/DefiLlama/LlamaSwap, Sperrfrist des Vaults,
  QuickSwap/Camelot im Reiter DEXe), `assembleRelease`/`lintRelease`, Zertifikat geprüft.
- Forks mit echten Verträgen: `FORK_DEAL=1 FORK_CHAIN=137|42161 FORK_DEXES=quickswap-v3|camelot-v3 npm run
  fork:anlegen` (300 USDC, Rest < 0,05 USDC); `FORK_CHAIN=137|42161 npm run e2e:algebra-fork` (Startkommando
  `DEX=quickswap-v3|camelot-v3`, Position über dem Preis → ein Rebalance, ein Tausch, Rest 0,05 % bzw. 0,01 %);
  `FORK_CHAIN=42161 npm run fork:vaults` (Fluid USDC).
- **Fork-Hinweise:** publicnode verlangt für ältere Blöcke einen Token (der Fork wird nach wenigen Minuten „alt“),
  drosselt bei 1200 Anfragen/min und beantwortet unbekannte Quittungen mit 403. Deshalb: `FORK_DEAL=1` (USDC per
  Speicher, Slot 9 bei Circle-USDC, statt Tausch über alle DEXe), anvil mit `--retries 20 --fork-retry-backoff
  2000` (kein `--compute-units-per-second`, das macht den Fork zu langsam), Quittungen im Test selbst abfragen
  (`mined`). ethers fragt für Chain 137 die Polygon-Gas-Station (in der Sandbox gesperrt): eigenes `Network` ohne
  Plugins. Arbitrum über `arb1.arbitrum.io` ging diesmal.
- Nicht am Gerät geprüft. `e2e:uniswap-v4-fork` nicht erneut (V4-Pfad unverändert bis auf `hookProblem`).

### Offen, in dieser Reihenfolge

1. **Am Handy bestätigen** (nur der Nutzer): aus 1.11.0 „Verlauf“ an Pools/Vaults, DefiLlama und LlamaSwap im
   App-Browser (Verbinden, eine kleine Transaktion), Hinweis „Besserer Pool“ mit „Zur Bridge“, eine QuickSwap- oder
   Camelot-Position (anlegen aus dem Pool-Finder bzw. auf deren Seite, Rebalance), Rechner-Bot auf Polygon; aus
   1.10.0 Vaults, „Zum Pool“, Uniswap V3 auf Robinhood Chain; aus 1.9.x Rebalance-Protokoll, V4, Multicall.
2. **Relay-Schlüssel vor dem 23.2.2027** (nur der Nutzer): bei relay.link beantragen, unter Optionen → „Bridge
   (Relay)“ eintragen. `/quote/v3` ist nur mit dem Fixture-Format getestet.
3. **Weitere DEXe:** ~~Pharaoh V3~~ (erledigt), ~~Thena Integral, Blackhole CLMM~~ (released
   in 1.13.0); andere Algebra-Integral-DEXe; Trader Joe (Liquidity Book, ganz anderes Modell).
   Aerodrome/Velodrome alt ist verworfen (Gauges tot). Farming-Rewards von QuickSwap/Camelot holt der Bot nicht ab.
4. **Uniswap V4 weiter:** ETH/WETH-Pools, Permit2-Signaturen statt Freigabe-Transaktionen, Positionssuche über einen
   Indexer; im Pool-Finder V4-Pools mit Hook (DefiLlama nennt die Hook-Adresse nicht, man müsste sie über den Pool
   nachschlagen).
5. **Uniswap, PancakeSwap, SushiSwap, QuickSwap, Camelot an einer echten Position prüfen** (Forks zeigen Anlegen und
   Rebalance mit echten Verträgen).
6. **„Die App soll wie meine neue Wallet-App werden“:** Screenshots fehlen weiter. Weitere Chains (Linea, Scroll,
   Mantle …) bräuchten ihre RPCs in der Umgebung der Sandbox, um die Adressen on-chain zu prüfen.
7. **Play Protect** (nur der Nutzer): Konto in der Android Developer Console, Paketname `de.aerobot.rebalancer` und
   Zertifikat (SHA-256 unten) registrieren.
8. PancakeSwap auf Robinhood Chain: QuoterV2 dort unbekannt. Vaults: Fork-Prüfung auf Ethereum/OP fehlt
   (`FORK_CHAIN=1|10 npm run fork:vaults`).

## Frühere Versionen (1.10.0 und davor)

**1.10.0** (versionCode 24, Wünsche: „Zum Pool“ statt Startseite, „Funktioniert Position anlegen?“, beste Vaults,
Pools und Vaults trennen, mehr Chains). Inhalt:

- **„Zum Pool“** statt „Bei Aero öffnen“:
  - `src/app/pool-details.ts` (`PoolDetailsClient`) fragt `https://yields.llama.fi/poolsEnriched?pool=<id>` ab. Die
    Antwort liefert `url` (die Seite des Pools bzw. Vaults) und `pool_old` (darin oft die Adresse; `addressIn`).
  - Ohne Link baut die App für Aero `https://app.aero.xyz/pools/<chain>-<pool>` (Adresse über `Trader.poolAddress`).
  - Wallet-Seiten öffnen sich im App-Browser (`openPage` → `isWalletOrigin`), andere im Handy-Browser.
  - `Http.java` `API_HOSTS` enthält `yields.llama.fi`. Pool-Finder zeigt bei Aero „CL50“ usw. als Pille.
- **Vault-Finder** (Reiter Pools, Umschalter `.segmented.finder-modes` „Pools | Vaults“, `finderMode` in ui.ts):
  - `src/vaults.ts`: `finderVaults` (DefiLlama `exposure: single`), Whitelist `PROTOCOLS` ohne KYC/RWA (Lending,
    Vaults, Festzins nur Pendle PT), TVL ab 100 Tsd. $, APY 0,05–200 %, `rankVaults`/`vaultScore` = min(APY, Ø30) ×
    log10(TVL)² × Historie, Gruppen Stables/ETH/BTC/Andere, `keepBestVaults` (gespeichert in `poolfinder2.vaults`).
  - `Yields.java` behält `single`-Einträge mit TVL ≥ 100 Tsd. $ und apy > 0,05 (+0,7 MB).
  - Oberfläche `src/app/vault-ui.ts` (`VaultView`): „Meine Vaults“, Liste `ol.vault-list > li.vault`, Knöpfe
    Einzahlen (`.vault-deposit`), „Zum Vault“ (poolsEnriched-Link), DefiLlama.
- **Einzahlen/Abheben ERC-4626** (`src/app/vault-trader.ts`, `VaultTrader`), einzahlbar (`erc4626: true`): Fluid,
  Morpho, Euler, Yearn, Spark Savings, Sky, IPOR, Harvest. YO und Superform bewusst nicht (Abheben gesperrt/asynchron).
  - `inspect` prüft `asset()` gegen DefiLlamas Token und ob der Vault Geld hält.
  - `planDeposit`: `maxDeposit` = 0 heißt „unbekannt“ (Morpho V2); > 2 % unter convertToShares → Ablehnung; ETH wird
    bei WETH gewrapped; Warnung bei Sperrfrist ≥ 60 s (`redemptionDelay`: `authority()` →
    `REDEMPTION_DELAY_IN_SECONDS()`).
  - `deposit`: Freigabe nur des Betrags, `eth_call`-Simulation, dann senden. `planWithdraw` simuliert vor der
    Bestätigung; `withdrawError` dekodiert `AccountIsLocked(uint256)` (`0xa592703b`, IPOR Fusion/Harvest Autopilot)
    zu „sperrt das Abheben noch bis <Zeit>“.
  - „Meine Vaults“: `src/app/my-vaults.ts` (`VaultBook`, Speicher `myVaults`, gelöscht bei „Wallet entfernen“),
    zählt im Gesamtguthaben (Wallet-Karte „In Vaults (n)“). Verlauf: Art `vault`.
- **Mehr Chains für den Bot:** Uniswap V3 und V4 auf **Robinhood Chain** (Adressen aus `Uniswap/contracts`
  `deployments/4663.md`, on-chain geprüft: Factory, WETH9, SwapRouter02 mit factoryV2, QuoterV2; V4 PositionManager,
  StateView, V4Quoter und UniversalRouter zeigen auf denselben PoolManager) und Uniswap V3 auf **Unichain** (on-chain
  geprüft). USDG (`0x5fc5…1d168`, 6 Stellen) als Stablecoin für Preise auf Robinhood. DefiLlama: auf Robinhood ist
  Uniswap V3 der größte DEX (Aktien-Token gegen USDG), auf Unichain liegt fast alles in Uniswap V4.
- **Schutz vor zu dünnen Pools beim Anlegen** (`Trader.planCreate`): Schöbe der Tausch ins Verhältnis den Preis aus
  der Range (`sqrtPriceX96After` des Quoters) oder käme laut `rangeShare` weniger als 90 % des Betrags in die
  Position, lehnt die App mit Erklärung ab; ab 1 % Preiswirkung Warnung. Gefunden auf den Forks: Unichain
  WETH/USDC 0,05 % und SushiSwap WPOL/USDC auf Polygon. **Der Rebalancer (`src/rebalancer.ts` planSwap) hat diese
  Prüfung noch nicht** (siehe Offen).
- `.break` in `web/style.css` ist jetzt `overflow-wrap: anywhere` (vorher brach `break-all` normale Wörter mitten).

Tests für 1.10.0 (alle grün):

- Nach dem Zusammenführen mit main: `npm test` (162), `tsc`, `npm run test:app` (82 ✔, neu: „Zum Pool“, Vaults mit `MockVault` aus `e2e/Mocks.sol`,
  Einzahlen 1.000 USDC, „In Vaults (1)“, Abheben 400 USDC, `myVaults` gelöscht; `/logo` wird im Test wie von
  `Logos.java` mit einem grauen Kreis beantwortet), `assembleRelease`/`lintRelease`, Zertifikat geprüft.
- Die Fork-Skripte nutzen die echte `SendLock` aus `src/chain.ts` (seit 1.9.3 mit `minNonce`/`settled`; ein
  selbstgebautes `{ run }` ergibt `nonce` NaN). Base-Fork über `base-rpc.publicnode.com` lief zuletzt ins
  Rate-Limit (HTTP 429, 1200 Anfragen/min); dann `FORK_URL=https://mainnet.base.org`.
- `npm run fork:anlegen` mit `FORK_CHAIN` (echte Pools, kein echtes Geld, je 300 Stablecoins, ±5 %, Rest < 3 %
  geprüft): Base (Aero gestaked, Uniswap, PancakeSwap, SushiSwap), BNB Chain (Uniswap, PancakeSwap, SushiSwap),
  Polygon (Uniswap; SushiSwap-Pools zu dünn → korrekt abgelehnt), Avalanche (Uniswap), Robinhood Chain (Uniswap
  USDG/NVDA), Unichain (Uniswap 0,3 %; 0,05 % zu dünn → abgelehnt). Base und Robinhood nach dem Zusammenführen
  noch einmal grün. **Aero auf Robinhood lässt sich nicht forken:**
  `fee()` des Pools ruft dort Arbitrum-Systemverträge, die anvil nicht hat (auf der echten Chain liefert `fee()` 207).
- `npm run fork:vaults` (Base): Harvest USDC, Morpho (Noon, Steakhouse), Fluid USDC, Yearn ysUSDC und TYD grün; IPOR
  Fusion und Harvest Autopilot: Einzahlen grün, sofortiges Abheben von der Sperrfrist abgelehnt (gewollt).
- `npm run e2e`/`e2e:uniswap`/`e2e:pancake`/`e2e:sushi` nicht erneut (Bot-Kern unverändert).
- Nur in Chromium (412 px) geprüft, nicht am Gerät.

Offen nach 1.10.0 (in 1.11.0 abgearbeitet, siehe oben): weitere DEXe, DefiLlama, Schutz vor dünnen Pools im
Rebalancer, Relay-Hinweis, V4 mit Hooks, besserer Pool über Chains, Vaults auf anderen Chains.

**1.9.3** (versionCode 23): Meldung des Nutzers: „Manchmal stürzt der Rebalance ab, der letzte hat mehr als 20 Minuten
gedauert, manchmal nimmt er nicht die volle Summe. Das muss drastisch optimiert werden.“ Ohne Protokoll des Nutzers
aus dem Code hergeleitet. Gefundene Ursachen:

- **Nachhinkende RPC-Knoten:** Öffentliche RPCs antworten aus mehreren Knoten, die App weicht bei 429 auf andere aus.
  Nach dem Entstaken lieferte `holderOf` noch den Gauge → `abortIfGone` meldete „von Hand gestaked“ und brach ab.
  Nach dem Abziehen deckelte `addWithdrawn` das Budget mit dem alten Guthaben → neue Position zu klein. Alte Nonce
  oder Schätzung → Fehler; nach 5 Fehlern hielt der Bot **für immer** an.
- **Mindestbeträge an Beträgen:** In ±1 % ändert 0,01 % Preis den Anteil eines Tokens um ~1 % → „Price slippage
  check“ beim Anlegen/Einzahlen/Abziehen. V4 zahlte L × (1 − Slippage) ein: scheiterte schon bei kleinsten Bewegungen.
- **Warten je Fehler:** Jeder Fehler wartete auf die nächste Prüfung (20 s offen, im Hintergrund Minuten).
- **Mindest-Stakezeit:** Echte Aero-Gauges auf Base: `minStakeBlocks` meist 70 (≈ 140 s), bei manchen **1500
  (≈ 50 min)**, `penaltyRate` 1e6 (100 %). Die alte Regel wartete, wenn `blocksLeft <= blocksStaked`, und zählte die
  Zeit außerhalb des Bereichs mit → über 20 min Warten möglich. **`earned()` des Gauges ist in der Frist 0** (zieht die
  Strafe schon ab), taugt also nicht als „lohnt sich“-Prüfung.
- Feste 15 min Pause nach 4 Neuplanungen.

Änderungen:

- `src/chain.ts`: `SendLock` merkt `minBlock`/`minNonce` (`settled`), `readTag` (Block der letzten Transaktion, 60 s
  lang), `nextNonce` (nie eine benutzte Nonce), `waitForBlock`, `Chain.caughtUp()` vor jedem Schritt und jedem Senden,
  `LaggingNodeError` (zählt als „keine Antwort“), „header/block not found“ als Knotenproblem. Auch in `tx.ts`,
  `wallet-home.ts`, `browser-wallet.ts` und den Guthaben im Trader.
- Rebalancer: Guthaben, `ownerOf`, Liquidität, Freigaben am `readTag`; `abortIfGone` liest bei fremdem Besitzer am
  neuesten Block nach, aber nie vor `minBlock` (Szenario G: die Position wurde **nach** der eigenen Transaktion
  weggeschickt, ein Nachlesen am alten Block hielte das für einen nachhinkenden Knoten), und wirft `LaggingNodeError`,
  wenn sie dort noch der Wallet gehört. Gas-Schätzung (`Chain.estimateAfterLastTx`) und Simulationen der Schritte
  (`Rebalancer.simulate`: abziehen, tauschen, anlegen, einzahlen) prüfen bei einem Fehler am `readTag` nach
  (`Chain.lagOrThrow`): klappt es dort → `LaggingNodeError` (keine Antwort, gleich neu), sonst echter Fehler. Der
  Zähler der schnellen Wiederholungen (`retries`) wird nach jedem gelungenen Schritt zurückgesetzt (vorher gab ein Lauf
  nach vier Hängern insgesamt auf, gefunden mit Szenario L). Fehlt beim Einzahlen einer der beiden Token, während der Preis im Bereich ist
  (Gebühren einer gestakten Position, Tausch zu klein), bleibt der Betrag als Rest (`keepAsLeftovers`); vorher wäre
  `increaseLiquidity` mit Liquidität 0 fünfmal gescheitert (App-Test „Entstaken per Schalter“). `runRebalance` läuft in einem Zug durch alle Schritte (`RUN_BUDGET_MS` 6 min,
  `MAX_ROUNDS` 40), Fehler werden nach 2/4/8/15 s im selben Lauf wiederholt. Eine offene Transaktion: `settlePending`
  wartet bis 60 s, dann endet der Lauf (andere Positionen kommen dran). Nach 5 Fehlern **Pause** 5/15/30/60 min
  (`retryAt`, `retryReason`, `failurePauses`) statt Anhalten; „Jetzt weiter“ in der App (`engine.resume`), die Engine
  plant die nächste Prüfung auf `retryAt`. Neuplanung: Pausen 3/8/15 min. `SaveError`: klappt das Speichern nicht,
  endet der Lauf sofort (sonst sendet er Schritte, die nach einem Neustart fehlen).
- Mindest-Stakezeit (`penaltyWait`): wartet nur, wenn die Zeit **im Bereich** seit dem Staken ≥ Restzeit (Blockzeit
  aus `depositBlock`, Cache `blockTimes`), Protokoll mit Uhrzeit.
- Mindestbeträge am **Preis** (`src/math.ts`: `depositMinimums`, `withdrawMinimums`, `minimumAmounts`): Beträge bei
  Preis ± Slippage, höchstens so streng wie bisher. V4: `liquidityWithinBand` (L, die bei ±0,05 % Preis noch passt,
  `DEPOSIT_PRICE_TOLERANCE_PERCENT`), auch im Trader (`mintV3`/`mintV4`).
- Volle Summe: `TOP_UP_SHARE` 0,3 % (vorher 1 %); neue Range um den Preis **nach** dem eigenen Tausch
  (`sqrtPriceX96After`, exaktes `tickAtSqrtPriceX96` in `uniswap-v4.ts`). Bei Compound/Nachlegen zählt die
  Tausch-Schwelle `DUST_FRACTION` gegen den Wert der ganzen Position (`heldValue`): Nachlegen bei V4 braucht dann nur
  die Einzahlung, keine Mini-Tausche und Freigaben. Pools mit nativem ETH nehmen beim Anlegen alles WETH und geben den
  Rest als WETH zurück: `depositV4` gibt beim Mint den erwarteten Rest (+¼) mit frei (`spare0`), sonst bräuchte das
  Nachlegen zwei neue Freigaben (Fork-Test: Gas 0,00111 statt < 0,001 ETH). Freigaben werden am `readTag` gelesen.
- Wakelock eines Durchlaufs in `NativeBridge.cycleBegin` 12 statt 10 min.
- Tests: `test/rebalance-robust.test.ts` (9), Szenario **L** in `e2e/lokaler-test.ts`: `CrashProvider.lagMs` liefert
  nach jeder Bestätigung 2,5 s lang Zustand vom Block davor (Lesen an späterem Block → „header not found“,
  `eth_blockNumber` aktuell), gestakte Position wird in einem Durchlauf rebalanced. Der V4-e2e nutzt einen echten
  `SendLock` im Wallet-Gerüst.

- `e2e/uniswap-v4-fork.ts`: Gas-Grenze 0,0012 ETH (gemessen 0,00106–0,00107, 1.9.2: 0,00079; die Mehrkosten sind die
  eine Nachlege-Einzahlung, siehe oben), dafür geprüft: höchstens zwei Tausche, ein zweiter unter 2 % des ersten
  (gemessen 1,7–1,9 USDC zu 306–309 USDC; der erste Tausch trifft das Verhältnis im echten Pool auf ~1 %), Nachlegen
  ohne neue Freigabe für den Position-Manager. `e2e/app-test.ts` gibt bei einer Zeitüberschreitung das Ende des
  Protokolls der App aus.

Tests für 1.9.3 (alle grün, auf dem endgültigen Stand): `npm test` (154), `tsc`, `npm run e2e` (A–I, S, T und neu L:
44 alte Antworten, ein Durchlauf, Rest 0,017 %), `e2e:uniswap`, `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4` (V1–V5),
`e2e:uniswap-v4-fork` (Gas 0,00103–0,00107 ETH), `npm run test:app` (74 ✔, „2166 in 310 Multicall3-Anfragen, 168
einzeln“), `assembleRelease`/`lintRelease` (0 Fehler, 4 Warnungen), Zertifikat geprüft. Nicht am Gerät geprüft.
Unterwegs gefunden und behoben: Szenario B (der neue Lauf machte nach gescheitertem Speichern weiter →
`SaveError`), G (Nachlesen am alten Block), App-Test Entstaken (einseitige Gebühren), L (Wiederholungszähler).

Davor **1.9.2** (versionCode 22): Auftrag „Weiter mit Optimierung“. Die Prüfung einer Position ist billiger. Sie läuft im
Hintergrund standardmäßig jede Minute (`intervalSeconds` 60), bei offener App alle 15 s.

- **Gemessen** an öffentlichen Positionen auf Base, nur lesend, im Modus Beobachten:

  | Position | Anfragen je Prüfung vorher | jetzt |
  |---|---|---|
  | Aero gestaked | 6 | 2, in der Mindest-Stakezeit 3 |
  | Aero ungestaked | 5 | 3 |
  | Uniswap V3 | 3 | 3 (unverändert, war schon so) |
  | Uniswap V4 | 2 | 2 (unverändert) |

  Die Runden sind von 5 auf 2 gesunken. Dazu kommt je Chain und Durchlauf `getBalance` der Engine (Gas-Anzeige und
  Verbindungsprüfung). Der Start eines Bots (`init`) braucht 17 statt 24 Anfragen.
- `AprReader` (`src/apr.ts`):
  - Tape-Raten je Pool und Gauge werden höchstens `TAPE_RATES_MAX_AGE_MS` (10 min) bzw. ein Zwölftel des Fensters
    gehalten. Ein Netzfehler wird nicht gehalten.
  - Liquidität, `stakedLiquidity` und `unstakedFee` werden jedes Mal gelesen, in derselben Runde wie die Tapes.
  - Die Gauge-Factory wird einmal je Gauge gelesen.
- Rebalancer:
  - `penaltyWindow`: `gaugeFactoryOf` (einmal je Gauge), `depositBlock` und `effectivePenaltyConfig` in einer Runde.
  - `knownBlock` = höchste gelesene Blocknummer. Liegt das Ende der Mindest-Stakezeit davor, wird `eth_blockNumber`
    nicht mehr gefragt. Das ist exakt, weil Blocknummern nur steigen.
  - **Nicht** `block.number` über Multicall3: Die Aero-Gauges auf Arbitrum zählen L2-Blöcke (`ArbCLGauge`, ArbSys),
    `block.number` im EVM von Arbitrum ist L1.
  - `readPosition` fragt `stakedContains` des zuletzt bekannten Gauges gleich mit (`positionGauges`). Die Antwort
    zählt nur, wenn die Position noch in demselben Gauge liegt.
  - `tokenInfo` liest Symbol und Dezimalstellen zusammen, laufende Anfragen werden geteilt (`pendingTokens`).
  - `poolMeta` liest beide Token zusammen; `initV3` und `initState` lesen in einer Runde.
- **Uniswap V4: Tausch passt jetzt beim ersten Mal.** Gefunden durch den Base-Fork-Test, der wegen der Gas-Schwelle
  fehlschlug. Der Code von 1.9.1 zeigte am selben Block dasselbe.
  - Ursache 1: Der V4-Quoter liefert keinen Preis nach dem Tausch. `priceAfter` rechnet mit der Liquidität im
    Bereich, die Tausche kreuzen aber Ticks. Im echten ETH/USDC-0,05-%-Pool auf Base bewegen 0,19 ETH den Preis um
    0,60 %, geschätzt waren 0,44 %. Folge: 15 % zu viel getauscht, dann zurückgetauscht und nachgelegt (Gas 0,00115
    statt 0,00079 ETH, zweimal Poolgebühr).
  - Lösung: `UniswapV4.quote` fragt zusätzlich 0,1 % mehr an (`MARGINAL_PART`). Der Grenzpreis der beiden Quotes
    ist der Preis am Ende des Tauschs (`marginalPriceAfter`, ganzzahlig). Bei zu kleiner Differenz
    (`MARGINAL_MIN_OUT`) oder einem Fehler gilt wie bisher `priceAfter`. Der Trader nutzt für `bestQuote` nur eine
    Quote (`withPriceAfter` false).
  - Ursache 2: **Protokollgebühr von Uniswap (Fee Switch)** auf V4-Pools, auf Base ETH/USDC 0,0125 % je Richtung
    (`slot0.protocolFee` = 512125, 12 Bit je Richtung). `swapFeePips` rechnet wie `ProtocolFeeLibrary.calculateSwapFee`.
    `UniswapV4.slot0().fee` ist jetzt die Gebühr des Tauschs (die größere Richtung), nicht nur `lpFee`.
  - Nach der Änderung im Fork: 0,17886 statt 0,19141 WETH getauscht, kein Nachlegen, Gas 0,00079 ETH.
- Tests: `test/apr-reader.test.ts` (Tape-Cache: Liquidität jedes Mal, Tapes nach 10 min, Netzfehler nicht gehalten,
  Gauge-Factory einmal), `test/uniswap-v4.test.ts` (`swapFeePips`, `marginalPriceAfter`).

Tests für 1.9.2 (alle grün): `npm test` (144), `tsc`, `npm run e2e` (A–I, S, T), `e2e:uniswap`, `e2e:pancake`,
`e2e:sushi` (nach den Änderungen am Rebalancer), `e2e:uniswap-v4` (V1–V5), `e2e:uniswap-v4-fork` (ohne Nachlegen),
`npm run test:app` (74 ✔, „2176 in 319 Multicall3-Anfragen, 149 einzeln“), `assembleRelease`/`lintRelease`,
Zertifikat geprüft. Nicht am Gerät geprüft.

Davor **1.9.1** (versionCode 21): Auftrag des Nutzers „Weiter optimiere“. Die App stellt weniger RPC-Anfragen und ist
schneller. Funktion und Oberfläche sind unverändert.

- **Multicall3-Bündelung** in `PostRpcProvider` (`src/app/platform.ts`, Helfer in `src/multicall.ts`):
  - Gebündelt werden einfache `eth_call`: nur `to`/`data`, Block `latest`, kein `from`/`value`/`gas`/Override, nicht
    an Multicall3 selbst.
  - Sie warten `BATCH_MICROTASKS` = 12 Microtasks. Bewusst kein Timer, weil WebView-Timer im Hintergrund gedrosselt
    werden. Dann gehen bis zu `MAX_BATCH` = 50 als ein `aggregate3` an `0xcA11…CA11`.
  - Revert mit Daten: synthetischer JSON-RPC-Fehler (code 3) über `getRpcError`, also `CALL_EXCEPTION`, und
    `isDefinite` ist wahr.
  - Revert ohne Daten: der Aufruf geht einzeln neu (es könnte Gas im Bündel gewesen sein).
  - Leere oder unlesbare Antwort: `multicall = false` für diese Chain, ab dann einzeln.
  - Keine Antwort (`isNoAnswer`): alle Aufrufe des Bündels werden mit diesem Fehler abgelehnt. Jede andere Ablehnung
    des Bündels: einzeln.
  - `RpcOptions.batchCalls: false` schaltet die Bündelung ab.
  - Multicall3 ist auf allen 11 Chains der App on-chain geprüft (gleicher Code).
  - Der Rechner-Bot ist unverändert: ethers `JsonRpcProvider` bündelt selbst als JSON-RPC-Liste.
- **Parallel statt nacheinander**, damit Bündel entstehen:
  - `PriceOracle` (`src/prices.ts`): Stables parallel, mit der alten Reihenfolge-Semantik (ein Fehler zählt nur vor
    dem ersten Preis). Laufende Anfragen werden geteilt (`pendingPrices`, `pendingTokens`). Die Pool-Suche liegt als
    Promise im Cache, eine fehlgeschlagene wird nicht gemerkt. token0 kommt aus der sortierten Paarung statt aus
    `token0()`.
  - Wallet: `chainBalances`; `token()` ohne `getCode` (merkt `null` nur bei `isDefinite`); Fabriken des Orakels.
  - Rebalancer:
    - `readPosition`/`readPositionV4` mit `allSettled`, Fehler in der alten Reihenfolge; Pool im Cache
      `positionPools`.
    - `observe` liest den Pool früh.
    - `buildView` liest Gebühren, Rewards, Preise und APR parallel.
    - `rewardRoute` fragt alle Pools gleichzeitig.
  - Engine: `findPositions` sucht auf allen Chains gleichzeitig, `findOn` braucht eine Runde je Art statt je
    Position.
  - Trader: `bestQuote` fragt alle DEXe und Pools gleichzeitig, ebenso `locateV3`/`locateV4`. Gleichstände gehen wie
    vorher an den früheren.
  - `enabledFees` in `dex-adapter.ts`.
- **Messung** (Guthaben einer großen Adresse auf 9 Chains, live):

  | Fall | Vorher | Jetzt |
  |---|---|---|
  | Erstes Laden | 1.028–1.030 Anfragen | 78–79 |
  | Nach 1 min | 57 | 17 |
  | Nach Ablauf der Preise | 538 | 35 |

  Im App-Test: „Lesende Aufrufe gebündelt: 2300 in 415 Multicall3-Anfragen, 363 einzeln“.
- **Tests:** `test/multicall.test.ts` (6) und `test/prices.test.ts` (3). `e2e/app-test.ts` setzt Multicall3 per
  `anvil_setCode` (`MULTICALL3_CODE` aus `src/multicall3-code.ts`, Code von Base) und prüft, dass gebündelt wird.

Tests für 1.9.1 (alle grün, auf dem endgültigen Stand): `npm test` (141), `tsc`, `npm run e2e` (A–I, S, T),
`e2e:uniswap`, `e2e:pancake`, `e2e:sushi`, `e2e:uniswap-v4` (V1–V5), `e2e:uniswap-v4-fork`, `npm run test:app`
(74 ✔), `assembleRelease`/`lintRelease` (0 Fehler, 4 Warnungen), Zertifikat geprüft. Nicht am Gerät geprüft.

Davor **1.9.0** (versionCode 20): Offen #3 aus 1.8.0, **Uniswap V4 im Bot**, dazu die Update-Suche über den neuesten Commit.
Auftrag des Nutzers: „Alles perfekt implementieren und optimieren“.

- **Kern `src/uniswap-v4.ts`:** PoolKey/`poolIdOf`, TickMath und Liquiditätsrechnung (exakt wie die Verträge),
  `withdrawData`/`depositData` (PositionManager `modifyLiquidities` mit Actions DECREASE/MINT/INCREASE/SETTLE_PAIR/
  TAKE_PAIR/CLOSE_CURRENCY/SWEEP/WRAP/UNWRAP), `swapData` (UniversalRouter `execute`: PERMIT2_TRANSFER_FROM/WRAP_ETH/
  V4_SWAP/UNWRAP_WETH), Klasse `UniswapV4` (StateView `getSlot0`/`getLiquidity`/`getFeeGrowthInside`/
  `getPositionInfo`, V4Quoter), `candidateKeys`/`keysForPair` (übliche Stufen, eigene Gebühr mit Tick-Spacing
  Gebühr/50 wie die Uniswap-App), `permit2ApproveData` (Ablauf 7 Tage), `findOwnedPositions`.
- **Natives ETH wird als WETH gebucht:** WRAP/UNWRAP in derselben Transaktion, jeder Fluss ist ein ERC-20-Transfer,
  die Buchhaltung des Rebalancers (Rest, Gebühren) bleibt wie bei V3. **Nur Pools ohne Hook**; ETH/WETH-Pools abgelehnt.
- **Freigaben über Permit2** (`ensureSpender` im Rebalancer, `approveV4` im Trader): Token → Permit2 und Permit2 →
  PositionManager/UniversalRouter, beides nur in Höhe des Betrags. Der e2e-Test prüft, dass keine Freigabe stehen bleibt.
- **Rebalancer** (`src/rebalancer.ts`): Zweige `withdrawV4`, `depositV4`, `readPositionV4`, `v4Oracle`; Rechner-Bot
  `DEX=uniswap-v4`, braucht `POSITION_ID` (V4-Positionen lassen sich nicht über das Wallet aufzählen) und
  `STATEVIEW_ADRESSE` (in `dexes.ts` für alle Chains hinterlegt). Gebühren-APR über den `FeeGrowthReader`.
- **`dexAdapter()` wirft jetzt bei unbekanntem DEX** (vorher stiller Rückfall auf Aero). `BOT_DEX_IDS` = aero,
  uniswap-v3, uniswap-v4, pancake-v3, sushi-v3; `OTHER_DEX_IDS` (Reiter DEXe) mit V4; `BOT_SLUGS` mit `uniswap-v4`.
  `isV3Style(dex)` trennt V3-Wege (Pool-Vertrag, Router) vom V4-Weg.
- **App:** Engine findet V4-Positionen über Transfer-Logs (`findOwnedPositions`: erst 500.000 Blöcke, dann die
  Grenze, die das RPC in seiner Ablehnung nennt, `namedLogLimit`, sonst die nächste kleinere Spanne; 16 Antworten bei
  weiten, 40 bei engen Spannen; Besitz per `ownerOf` parallel). `findPositions` meldet `partial` → Hinweis „nur die
  letzten Tage durchsucht … mit Nummer hinzufügen“. Live geprüft: Base 50.000 (über publicnode, mainnet.base.org gibt
  429 und die App weicht aus), Polygon/OP/BNB 10.000, Arbitrum ≥ 500.000, Unichain 1.000 (≈ 11 h zurück).
  `PostRpcProvider` übernimmt bei HTTP-4xx die Meldung des RPCs in den Fehler (`rpcErrorMessage`, ohne URL-Pfad).
- **Trader:** Tauschen direkt in V4-Pools (Quote aller `candidateKeys`, `v4SwapCall` über den UniversalRouter),
  „Im Bot anlegen“ mit V4 (`locateV4` nimmt den Pool mit der meisten Liquidität, `mintV4` simuliert vor dem Senden),
  Zap. Pool-Finder: V4 Bot-fähig außer `poolMeta` mit „hook“/„dynamic“; `samePair` setzt natives 0x0 = WETH, damit
  „Besserer Pool“ auch ETH-Pools von V4 vergleicht. Reiter DEXe: Uniswap V4 mit Hinweis (ohne Hook, ETH, Permit2).
  Browser-Wallet benennt V4-PositionManager, UniversalRouter und dekodiert `Permit2.approve`.
- **Updater:** liest erst `api.github.com/repos/…/commits/main` (Accept `application/vnd.github.sha`, 60 Anfragen/h
  ohne Token), dann `version.json` und APK unter diesem Commit (`raw…/<sha>/release/`, Muster geprüft); ohne Antwort
  wie bisher `main`. Gilt ab der installierten 1.9.0, das Update auf 1.9.0 selbst kommt noch über den alten Weg.
- **Tests:** `test/uniswap-v4.test.ts` (Mathe, Calldata, Schlüssel, Suche, `namedLogLimit`), `test/pools.test.ts`
  (V4 Bot-fähig, Hook nicht, besserer Pool mit nativem ETH), `test/http.test.ts` (4xx-Meldung), ABI-Snapshot mit
  V4 PositionManager, StateView, V4Quoter, UniversalRouter. `npm run e2e:uniswap-v4` (Port 8551, echte Artefakte aus
  npm: v4-core 1.0.2, v4-periphery 1.0.3, universal-router 2.0.0, Permit2-Code per `anvil_setCode`): V1 Rebalance mit
  nativem ETH über das Startkommando, V2 Compound, V3 ERC-20-Pool, V4 Status und Ablehnung ohne POSITION_ID, V5
  Trader (Tauschen ETH↔USDC, Anlegen in beiden Pools). `npm run e2e:uniswap-v4-fork` (Port 8552, Base-Fork,
  `E2E_FORK_URL`, Standard mainnet.base.org): echte Verträge und echter ETH/USDC-0,05-%-Pool, Rebalance in einem
  Lauf, Gas ≈ 0,0008 ETH.

Tests für 1.9.0 (alle grün): `npm test` (132), `tsc`, `npm run e2e` (A–I, S, T), `e2e:uniswap`, `e2e:pancake`,
`e2e:sushi`, `e2e:uniswap-v4` (V1–V5), `e2e:uniswap-v4-fork`, `npm run test:app` (mit Uniswap V4 im Reiter DEXe),
`assembleRelease`/`lintRelease` (0 Fehler), Zertifikat geprüft. V4-Adressen auf allen 8 Chains on-chain geprüft
(PoolManager, WETH, Quotes). Nicht am Gerät und nicht mit einer echten Position des Nutzers geprüft.

Davor **1.8.0** (versionCode 19), Wünsche des Nutzers (mit Screenshots von KyberSwap „Earn“): gestakter Betrag im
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
- **`BOT_DEX_IDS`** (`src/dexes.ts`): nur diese DEXe in Schleifen (Trader, Browser-Wallet, Positionssuche); seit
  1.9.0 mit `uniswap-v4`.
- **Uniswap V4:** Verträge in `dexes.ts` (PositionManager, StateView, PoolManager, UniversalRouter, Permit2); seit
  1.9.0 im Bot (siehe oben).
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

**Update-Hinweis:** Bis 1.8.0 meldete die App direkt nach dem Push oft noch „neueste Version“, weil
raw.githubusercontent.com den Stand von `main` einige Minuten alt liefert (trotz `?t=<Zeit>`). Ab 1.9.0 liest der
Updater erst den Commit von `main` über `api.github.com` und lädt `version.json` und APK unter dem Commit-Hash (siehe
1.9.0). Für Nutzer mit 1.8.0 oder älter gilt noch: nach 5 min „Nach Updates suchen“.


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
  (adaptives Icon, Hintergrundebene; kein monochrome, siehe Stolpersteine),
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

Offen (Stand 1.9.3), übernommen in die Liste oben unter 1.10.0. Punkt 1 von damals gilt weiter:
**1.9.3, 1.9.2, 1.9.1, 1.9.0 und 1.8.0 am Handy bestätigen:** Aus 1.9.3: Rebalance läuft in einem Zug durch (Dauer
im Protokoll), kein Abbruch „von Hand gestaked“, Rest nach dem Rebalance klein, bei 5 Fehlern „pausiert bis …“ mit
„Jetzt weiter“. Aus 1.9.2: APR plausibel, Hinweis zur Mindest-Stakezeit, Rebalance einer V4-Position ohne „Nicht
alles hat gepasst … nachgelegt“. Aus 1.9.1: Guthaben, Positionen und Suche schneller. Aus 1.9.0: V4-Position
hinzufügen/anlegen, Rebalance/Compound beobachten, Permit2-Freigaben, Update-Suche über den Commit. Aus 1.8.0:
Gesamtguthaben, Logos, Bridge, Tauschen, Zap, Pool-Finder, SushiSwap, BNB/Polygon. `Logos.java`, `Http.request`,
`Yields.java` und `AppLock.java` sind nicht auf einem Gerät geprüft.


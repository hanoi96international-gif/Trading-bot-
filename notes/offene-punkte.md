# Offene Punkte (Stand 23.12.2026 abends, nach 1.67.0)

Zusammengeführt aus allen Übergaben in CLAUDE.md, der README, den Notizen und dem Code. Jeder Punkt ist gegen den
Stand im Repo geprüft; Erledigtes aus alten Listen steht hier nicht mehr.

## 0. Aufträge des Nutzers, die gerade laufen

**Auftrag vom 23.12.2026 (Fotos: Formular „… auf Meteora anlegen“, Positionskarten, Übersicht), noch offen, als Nächstes:**
1. **Eigene Range:** „Hier muss man auch eine manuelle Range auswählen können nicht nur die vorgefertigte“ (heute nur ±1, 2, 5, 10, 20 % und Auto).
2. **Einsatz:** „Und bei Einsatz 25% 50% 75% und Max auswählbar machen“. „Max“ muss Miete, Gebühren und ein fehlendes Bin-Array übrig lassen.
3. Dabei aufgefallen: Die Kosten (Miete, Bin-Array) stehen klein im Fließtext, bei kleinen Beträgen sind sie ein großer Teil des Einsatzes (Wunsch des Nutzers:
   Kosten vorher und auffällig). Die erwartete APR gilt dort immer für 1.000 $, nicht für den eingetragenen Betrag.
4. **Fehler, geht vor:** „Gewinn und Verlust beim gesamt Guthaben und einzelpositionen nicht korrekt“ (Fotos). **In Arbeit auf dem Branch (Stand 23.12.2026 abends):**
   - **Ursache Gesamtguthaben:** Die Aufzeichnung wurde verworfen, sobald sich die gelesenen Chains, Solana, HyperCore oder die Zahl der Vaults änderten, also bei jedem
     Start der App. Ein- und Auszahlungen zählten als Gewinn bzw. Verlust. Chains nur mit Guthaben und ohne Position fehlten nach einem Start in der Summe.
   - **Ursache Positionen:** Der Wert begann erst nach dem Anlegen. Tausch, Gebühren und auf Solana die Miete der Konten fehlten; in Pools mit SOL kann das bei kleinen
     Beträgen ein großer Teil des Einsatzes sein (ein fehlendes Bin-Array kostet etwa 0,026 SOL und kommt nicht zurück).
   - **Geschrieben:** `worth-history.ts` neu (Teile des Werts, `moneyMoved` erkennt Geld von außen, 8 Unit-Tests grün), Einbindung in `ui.ts`, `solana-ui.ts`, `hypercore-ui.ts`;
     `beginWithMoneyIn` (`pnl.ts`), `opening` (`earnings.ts`), `openedWith` (`rebalancer.ts`), `Trader.spending`, `opened`/`flowIn`/`rentLamports` (`solana-positions.ts`).
   - **Fehlt noch:** Unit-Tests für das Anlegen auf Solana und EVM, ganzer `npm test`, App-Test, `e2e`, `e2e:solana`, README, Release als 1.68.0. Bestehende Positionen
     lassen sich nicht nachrechnen: Ihre Kosten vom Anlegen kennt die App nicht.
5. **Design:** Solana-Positionen sollen „genau so vom Design aussehen wie die evm“ (Fotos beider Karten): Range-Block, Knöpfe mit Symbolen, Modus-Leiste, Erträge,
   Auto-Compound mit Knopf, Zusammensetzung des Werts, Verlauf, Einstellungen.

**Vorgeschlagen am 23.12.2026, Antwort steht aus** (Frage des Nutzers: „Was fehlt noch damit die App perfekt ist?“):
1. **Stablecoin-Wächter:** warnt, wenn ein Stablecoin deiner Positionen oder Bots vom Dollar abweicht, auf Wunsch mit Ausstieg.
2. **Sparplan direkt für ETF- und Aktien-Token:** erledigt mit 1.67.0 (Nutzer: „Ja weitermachen“).
3. **Betrieb ohne Handy** (eigener kleiner Rechner oder Server) und eine **Steuer-Übersicht**.

4. **Angebote der Jupiter-Händler** (RFQ): Damit wären viele Fonds auf Solana kaufbar, die keinen Pool haben (VTx, AIQon, BOTZon, QTUMon,
   DTCRon …; am 23.12.2026 kamen von 100 $ hin und zurück 99,45 bis 99,70 $ an). Entwurf mit strenger Prüfung der Transaktion in
   `notes/aktien-etf/README.md`; ohne echtes Geld nicht prüfbar.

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
2. **Graue Token-Logos:** Foto (DEX- und Chain-Logos sind seit 1.35.0 eingebaut).
3. **„Die App hat noch zu viele Fehler“:** Fotos der Fehler.
4. **„Wie meine neue Wallet-App“:** Screenshots.
5. **Gemessen, nicht gebaut, nur mit Zustimmung:** RSI-Stimme nur für „Ruhig“. (Risiko „Ruhig“/„Normal“: seit 1.66.0 auf
   der Karte jederzeit wählbar, wie vom Nutzer gewünscht. Zinsen auf freies Geld: je Bot mit „Zinsen erlauben …“.)

## 4. Technisch offen (ohne Auftrag), nach Nutzen

Erledigt in 1.60.0: Uniswap-V4-Suche ohne Zeitgrenze, Lücken im Pool-Finder (Seiten der DEXe, Gebühren-Pools von
Thena/KittenSwap, Fables ohne FABLES, Pool über die Adresse), Kopf des Reiters Pools, Startzeit, Fables-APR in der Web-App, SOL staken, gemessenes Ergebnis am Lern-Trader.

Erledigt in 1.61.0: Sparplan, Kurs-Order und Gas-Wächter auf Solana, Dollar auf Solana verzinsen (Jupiter Lend), Hinweis
auf bessere Solana-Pools, Token-Liste und ETF-Katalog vom 22.12.2026.

Erledigt in 1.62.0: Pool-Wechsler und Zins-Optimierer auf Solana, Anteil des Protokolls auf Unichain gelesen (nichts),
Tausche über KyberSwap und Velora auf Forks ausgeführt.

Erledigt in 1.63.0: Gewinn/Verlust übersteht Neustart, Update und Rebalance, auch auf Solana; die Seite zeichnet sich ohne
Netz nicht mehr ständig neu. CLAUDE.md gekürzt (31 statt 480 KB, Rest in `notes/verlauf.md`).

Geprüft, nicht nötig: Ernte-Bot auf Solana (Merkl hat kein Solana; Rewards der DEXe hängen an der Position).

1. **Kamino auf Solana:** geprüft am 22.12.2026, es ginge über eine eigene Anbindung (Jupiter handelt die Anteile nicht). Der
   Vault mit 8 % lässt gerade nichts abheben; Allez USDC zahlt 5,9 % gegen 4,3 % bei Jupiter Lend (16 $ im Jahr je 1.000 $),
   USDG bringt keinen Vorteil. Empfehlung: nicht bauen, **Antwort steht aus** (`notes/kamino/README.md`).
2. **Weitere Chains:** Ertrag der Pools am Tag laut DefiLlama (22.12.2026, nur DEXe, die der Code ohne neues Modell
   könnte): Monad Uniswap V3 3,9 Tsd. $ (4,4 Mio. $ TVL), Sonic Shadow 1,7 Tsd. $, Linea Etherex 1,4 Tsd. $, Celo Uniswap
   V3 1,3 Tsd. $; Scroll nichts. Wenig gegen Base oder die Robinhood Chain; braucht je Chain RPC, Adressen, Fork-Test.
3. **Merkl „Subscribed“:** Kampagnen, bei denen man die V4-Position anmelden muss (sieben Pools mit TEL zu 100 $ am Tag).
4. **Web-App:** LUTE von Alandale nicht abholbar (Server ohne CORS, ohne eigenen Server nicht lösbar).
5. **Reste der APR-Prüfung** (`notes/apr-pruefung/README.md`): der gemerkte Zähler nach einem Tag live (`buecher.ts`, prüfbar ab dem
   24.12.2026). Das Mittel über 30 Tage bleibt überall die Zahl der Quelle.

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

6. **Suche nach Fables-Positionen auf einem neuen Gerät** dauert etwa 2,5 min (139 Abfragen der Logs, eine je Hook und 10 Mio. Blöcke, und
   die Robinhood Chain wächst schnell). Eine Abfrage für alle 13 Hooks zugleich (`address` als Liste) käme mit etwa 11 aus
   (`scanFablesRanges` in `src/fables.ts`; den gemerkten Stand je Hook dabei beachten).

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
- Thena-Bonus in der APR (Bonus gerade 0).
- Status echter Bridge-Vorgänge: `GET /intents/status/v3` antwortet zwar ohne Schlüssel, braucht aber die `requestId` aus dem
  Angebot. Versucht am 22.12.2026: Die Nummer in den Einzahlungen auf der Chain ist eine andere (Antwort „unknown“), und eine
  Liste der Vorgänge (`/requests/v3`) gibt es nur mit Schlüssel.
- Relay mit Schlüssel (`/quote/v3`): Antworten mit gültigem Schlüssel sind nur aus Relays Doku nachgebaut
  (`test/helpers/relay-v3.ts`), die Bridge des Nutzers lief damit schon in 1.65.0 (zwischen EVM-Chains). In der Cloud-Umgebung ist
  `api.relay.link` seit dem 22.12.2026 frei; einen Schlüssel dafür wollte der Nutzer dort nicht hinterlegen: nicht noch
  einmal danach fragen.

## 6. Entschieden, nicht bauen

Wartezeit bleibt 30 s (Nutzer, 21.12.2026); delta-neutrale Position, asymmetrische Range, Volatilitäts-Pause
(gemessen, kein Plus); Neuaufstellen ohne Tausch, andere Regeln für Portfolio-Trader und Sparplan (22.12.2026, kein Plus); Arbitrage/MEV, Sniping, Copy-Trading, Grid-Trading; Hydrex, Alien Base, Arrowfarm, Metric;
Uniswap-V4-Pools, deren Hook bei Ein- und Auszahlungen mitredet oder mehr als 3 % je Tausch nimmt; ETH/WETH-Pools. (V4-Pools mit den
übrigen Hooks sind seit 1.66.3 drin, auf Wunsch des Nutzers.) Seit 1.60.0 auch: Trader Joe (27 Pools, 3,7 Mio. $ TVL, eigenes Modell), Logos aus `app.js`
auslagern (nur 40 ms).

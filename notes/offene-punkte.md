# Offene Punkte (Stand Nacht zum 23.12.2026, nach 1.66.0)

Zusammengeführt aus allen Übergaben in CLAUDE.md, der README, den Notizen und dem Code. Jeder Punkt ist gegen den
Stand im Repo geprüft; Erledigtes aus alten Listen steht hier nicht mehr.

## 0. Aufträge des Nutzers, die gerade laufen (zuerst)

1. **„Meteora antwortet gerade nicht.“ beim Anlegen** (Foto vom 22.12.2026, SQQQ/SOL auf Meteora). Ursache gefunden und mit dem
   echten Code nachgestellt: Jupiter findet durch diesen Pool nur in einer Richtung einen Weg (HTTP 400 `NO_ROUTES_FOUND`), die
   App hielt das für einen Ausfall. Der Pool ist außerdem fast leer: etwa 60 $ um den Preis statt 12.857 $ laut DefiLlama. Die
   14.383 % der Tabelle „APR je Range“ waren damit nicht erreichbar.
   - **Fertig im Code (Branch, nicht released):** Der Pool wird über Bin-Schritt und Gebühr auf der Chain gefunden, Jupiter
     ergänzt nur (`offersOf`, `meteoraOffers` in `solana-positions.ts`). Die App liest, was ein Pool jetzt noch hält
     (`held0/held1`, `heldUsd`); fehlen mehr als 20 %, zählt nur der passende Teil der Gebühren (`leftShare`, `drained` in
     `gauge-pools.ts`). Pools mit weniger als der Hälfte stehen hinten (`rankPools` mit `emptied`). Der Pool-Wechsler zieht nicht
     in geleerte Pools um (`findPool`).
   - **Fehlt noch, Oberfläche:** `ui.ts`: `binStep` in `createFromFinder` mitgeben, `emptied: this.rangeReader.emptied(pools)` in
     `poolResults`, auf der Karte „Fast leer“ mit altem und neuem Betrag, APR durchgestrichen, `dailyPer1000` mit `drained`,
     Hinweis in `rangeAprBox` und in beiden Dialogen zum Anlegen. `solana-positions-ui.ts`: `pairPoolsDialog` mit `binStep`,
     „Der erste ist der Pool aus dem Pool-Finder“ nur bei `wanted`, Warnung bei geleertem Pool.
   - **Fehlt noch, Prüfung:** neue Unit-Tests (Jupiter 400, beide Richtungen, geleerter Pool), Block im App-Test, README, dann
     Release 1.66.1 (versionCode 95).
   - **Dabei überlegen:** In fast leeren Pools kann der Preis neben dem Markt liegen, wer einzahlt, verliert die Differenz. Vor
     dem Anlegen den Pool-Preis mit dem Marktpreis vergleichen (Solana und EVM; bisher prüft das nur der Tausch).
2. **APR wirklich aller Pools auf den Prüfstand stellen** (Nutzer, 22.12.2026: „Für alle Pools die apr auf den Prüfstand stellen in
   die to do“, „Für wirklich alle Pools“). Jeder DEX, jede Chain, jede Quelle: APR 24 h, Ø 30 Tage, APR je Range, Rewards, TVL
   und Volumen gegen unabhängige Zahlen messen, Fehler beheben, Ergebnis nach `notes/apr-pruefung/`.
   - **Gemessen bisher, nur Meteora** (22.12.2026, `notes/apr-pruefung/README.md`): Von den 100 Pools mit der höchsten APR ist
     bei 41 mehr als die Hälfte des Geldes abgezogen, bei 24 mehr als 90 %.
   - **Offen:** Orca, Raydium, alle EVM-DEXe und Chains, die Quellen KyberSwap, Merkl, GeckoTerminal, DexScreener.
   - **In der Umgebung gesperrt (22.12.2026):** api.geckoterminal.com, api.orca.so, api-v3.raydium.io, earn-service.kyberswap.com
     und die Knoten für Arbitrum, Optimism, Polygon und Unichain. Erst alles messen, was ohne sie geht (Base, Ethereum, BNB
     Chain, Avalanche, Robinhood Chain, HyperEVM, Ink, X Layer), dann um die Freigabe bitten.

## 1. Sofort, nur der Nutzer (Geld und Fristen)

Erledigt (Nutzer, 22.12.2026): Arbitrum-Position, ETH aufgefüllt, Relay-Schlüssel eingetragen (die Bridge läuft damit; beim
ersten Mal war ein falscher Text eingefügt, seit 1.66.0 prüft die App das).

1. **Google-Registrierung: jetzt nichts tun** (berichtigt am 22.12.2026): Das kostenlose Konto nimmt nur Paketnamen, die es
   auf Android noch nie gab, geht hier also nicht; das volle kostet 25 $ und verlangt den Ausweis. Pflicht wird es 2027, ohne
   Termin für Deutschland, und ein kostenloser Umweg am Handy bleibt.

Alle Schritte zum Mitmachen: `notes/anleitung-nutzer.md`.

## 2. Am Gerät prüfen, nur der Nutzer

Kein Release seit 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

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
Uniswap-V4-Pools mit Hook-Rechten an den Beträgen; ETH/WETH-Pools. Seit 1.60.0 auch: V4-Pools mit Hook im Pool-Finder (die
erlaubten zahlen fast alle 1 bis 6 %), Trader Joe (27 Pools, 3,7 Mio. $ TVL, eigenes Modell), Logos aus `app.js`
auslagern (nur 40 ms).

# Offene Punkte (Stand 22.12.2026 nachts, zu 1.65.0; 1.66.0 in Arbeit)

Zusammengeführt aus allen Übergaben in CLAUDE.md, der README, den Notizen und dem Code. Jeder Punkt ist gegen den
Stand im Repo geprüft; Erledigtes aus alten Listen steht hier nicht mehr.

## 0. In Arbeit: 1.66.0, Aktien und fehlende Fonds (nur auf dem Branch, nicht released)

Auftrag vom 22.12.2026: prüfen, ob alle ETFs, Krypto-Körbe, Aktien, Wertpapiere und Edelmetalle erfasst sind. Sie waren es
nicht; alle Befunde stehen in `notes/aktien-etf/README.md`.

**Schon im Code** (`tsc` sauber, noch ohne eigene Tests, nie in der App angesehen):
- Reiter „ETF & Aktien“ mit der Gruppe „Aktien“ (376 Einträge), Solana als vollwertige Chain, gehebelte ETFs mit Warnung.
- Katalog mit 510 statt 483 Fonds, Metallen und Körben, Token-Liste neu, jetzt auch X Layer und Mantle.
- Pool-Finder erkennt Aktien-Pools auf Solana und X Layer als „Aktien“ statt „Krypto“.
- Live-Kurse der Aktien (`src/app/stock-market.ts`: Jupiter, DexScreener, für X Layer GeckoTerminal).

**Noch zu tun, in dieser Reihenfolge:**
1. **Hyperliquid-Karte:** Aktien, vorbörsliche Firmen und Währungen zeigen (158 von 201 Märkten sind verborgen). Plan, Namen
   und Token-Ids in `notes/aktien-etf/README.md`; Dateien `src/hyperliquid-funds.ts`, `src/app/hl-funds.ts`.
2. **Neun neue Coinbase-Token auf Base** (UBERc, SOXXc, IQQc …): erst beweisen, dass sie von Coinbase sind, dann aufnehmen.
   Dazu MNST von Robinhood (aus dessen Fabrik) und MCDon von Ondo auf BNB.
3. **Unit-Tests:** Zwei scheitern gerade, weil sich die Daten geändert haben: `hyperliquid-funds.test.ts` (Symbol jetzt
   `thBILL` statt `THBILL`) und `rwa.test.ts` („valid addresses …“, Token ohne EVM-Chain). Neue Tests für `stock-tokens.ts`,
   `stock-market.ts`, `rwaSolana`/`rankRwa` mit Solana, Aktien in `pools.ts`, neue Arten bei Hyperliquid.
4. **App-Test** (`e2e/app-test.ts`): Zahlen und erste Einträge im ETF-Teil ändern sich, Antworten für Jupiter
   (`tokens/v2/search`) und DexScreener (`tokens/v1`) nachspielen, höchstens 15 Aufrufe an GeckoTerminal. Bilder ansehen.
5. **README** (Abschnitt ETF, Pool-Finder, „Für Entwickler“), Version 1.66.0 / versionCode 94, ganze Testrunde, Release.

## 1. Sofort, nur der Nutzer (Geld und Fristen)

Erledigt (Nutzer, 22.12.2026): Arbitrum-Position, ETH aufgefüllt.

1. **Relay-Schlüssel:** Relay drosselt Anfragen ohne Schlüssel schon seit dem 11.12.2026 (HTTP 429 nach wenigen
   Angeboten), stärker ab 9.1.2027, Abschaltung des alten Zugangs am 23.2.2027. Betroffen: Bridge, Portfolio-Trader
   über Chains, Pool-Wechsler über Chains. Schlüssel bei relay.link beantragen, unter Optionen → „Bridge (Relay)“.
2. **Play Protect:** Paketname `de.aerobot.rebalancer` und Zertifikat in der Android Developer Console registrieren.

## 2. Am Gerät prüfen, nur der Nutzer

Kein Release seit 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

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
5. **Gemessen, nicht gebaut, nur mit Zustimmung:** Portfolio-Trader Risiko „Normal“ statt „Ruhig“ (mehr Ertrag,
   Rückgang 42 statt 29 %), RSI-Stimme nur für „Ruhig“. Zinsen auf freies Geld gibt es, je Bot mit „Zinsen
   erlauben …“.
6. Optional **Demo-Schlüssel von CoinGecko**: dann lassen sich Token-Liste und ETF-Katalog schnell neu erzeugen.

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

## 5. Fehlende Prüfungen mit echten Verträgen

- Perps und Funding-Carry: Signaturen und Lesen sind an der echten Börse geprüft (`npm run check:hyperliquid`,
  22.12.2026), eine Order mit Geld nie. Der Ablauf der Bots nur gegen eine nachgespielte Börse.
- Pool-Wechsler über Chains: Angebot und Einzahlung bei Relay sind mit echten Angeboten auf Forks geprüft (`npm run
  fork:relay`, 22.12.2026, Base ↔ Arbitrum, USDC und WETH, −0,01 bis −0,07 %); Ankunft und Rückerstattung nur
  nachgespielt (den Status echter Vorgänge gibt Relay nur mit Schlüssel heraus: mit dem Schlüssel des Nutzers prüfbar).
- Privat senden (Ethereum, BNB Chain): Die echten Knoten antworten wie erwartet (`npm run check:privat`), ein echter Tausch darüber steht aus.
- HLP: Der Server nahm die Signatur an (Wegwerf-Schlüssel ohne Konto), nie mit echtem Geld eingezahlt.
- Thena-Bonus in der APR (Bonus gerade 0).
- Setup-Skript der Umgebung (gespeichert am 22.12.2026) in einer frischen Session: `ls /opt/conan-tools`.

## 6. Entschieden, nicht bauen

Wartezeit bleibt 30 s (Nutzer, 21.12.2026); delta-neutrale Position, asymmetrische Range, Volatilitäts-Pause
(gemessen, kein Plus); Neuaufstellen ohne Tausch, andere Regeln für Portfolio-Trader und Sparplan (22.12.2026, kein Plus); Arbitrage/MEV, Sniping, Copy-Trading, Grid-Trading; Hydrex, Alien Base, Arrowfarm, Metric;
Uniswap-V4-Pools mit Hook-Rechten an den Beträgen; ETH/WETH-Pools. Seit 1.60.0 auch: V4-Pools mit Hook im Pool-Finder (die
erlaubten zahlen fast alle 1 bis 6 %), Trader Joe (27 Pools, 3,7 Mio. $ TVL, eigenes Modell), Logos aus `app.js`
auslagern (nur 40 ms).

# Offene Punkte (Stand 22.12.2026 abends, zu 1.61.0)

Zusammengeführt aus allen Übergaben in CLAUDE.md, der README, den Notizen und dem Code. Jeder Punkt ist gegen den
Stand im Repo geprüft; Erledigtes aus alten Listen steht hier nicht mehr.

## 1. Sofort, nur der Nutzer (Geld und Fristen)

1. **Arbitrum-Position:** ETH ins Wallet (Bridge), dann „Jetzt weiter“. Bis dahin liegen die Tokens im Wallet.
2. **Relay-Schlüssel:** Relay drosselt Anfragen ohne Schlüssel schon seit dem 11.12.2026 (HTTP 429 nach wenigen
   Angeboten), stärker ab 9.1.2027, Abschaltung des alten Zugangs am 23.2.2027. Betroffen: Bridge, Portfolio-Trader
   über Chains, Pool-Wechsler über Chains. Schlüssel bei relay.link beantragen, unter Optionen → „Bridge (Relay)“.
3. **Play Protect:** Paketname `de.aerobot.rebalancer` und Zertifikat in der Android Developer Console registrieren.

## 2. Am Gerät prüfen, nur der Nutzer

Kein Release seit 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

- **Rebalance:** enge Range (±0,5 %), Pool auf Ink eröffnen (früher „execution error“), wenig Gas (Protokoll
  „Gebühren-Obergrenze … gesenkt“, „⛽ Gas aus dem Budget nachgekauft“).
- **Automatik:** „Compound automatisch (nach Gas)“, „Range automatisch“, Tageslimit bei engen Ranges.
- **Bots klein mit echtem Geld (erst Testmodus):** Sparplan, Kurs-Order, Zins-Optimierer, Ernte-Bot, Gas-Wächter,
  Positions-Schutz, Portfolio-Trader (Spot und Perps), Funding-Carry, Pool-Wechsler (auch über Chains).
- **Neuere DEXe:** Fables, Alandale, Supernova, Hybra, KittenSwap, Nest, CAKE-Farm, Blackhole/Thena, QuickSwap/Camelot,
  Pharaoh (PHAR in der APR), Uniswap V4, PancakeSwap auf der Robinhood Chain.
- **Solana:** Orca, Raydium, Meteora (ab 1.58.0: „Range & APR“, Range automatisch, Wartezeit, Schutz, „Auszahlen als“,
  SOL-Nachkauf), xStocks, Jupiter, Solana-Wallet für Seiten.
- **HyperCore:** Bridge, Spot ↔ Perps, große Blöcke.
- **Solana-Bots (ab 1.61.0):** Sparplan auf Solana erst im Testmodus, „Verzinsen“ und „Zurück“ mit kleinem Betrag.
- **Merkl (ab 1.59.0):** Karte „Rewards bei Merkl“ auf der Übersicht, „Abholen“.
- **iPhone-Web-App:** Reiter-Leiste, WalletConnect, Face ID / Touch ID, Fables-Suche, Bildschirm an.

## 3. Antworten und Material vom Nutzer

1. **Fables-Spiegel:** läuft etwa 4- bis 8-mal am Tag statt alle 15 min (21.12.2026: 02:33, 09:37, 19:30 UTC, alle
   erfolgreich). So lassen oder externer Zeitgeber (braucht einen GitHub-Schlüssel des Nutzers)? Seit 1.47.0 gefragt.
2. **Graue Token-Logos:** Foto (DEX- und Chain-Logos sind seit 1.35.0 eingebaut).
3. **„Die App hat noch zu viele Fehler“:** Fotos der Fehler.
4. **„Wie meine neue Wallet-App“:** Screenshots.
5. **Gemessen, nicht gebaut, nur mit Zustimmung:** Portfolio-Trader Risiko „Normal“ statt „Ruhig“ (mehr Ertrag,
   Rückgang 42 statt 29 %), RSI-Stimme nur für „Ruhig“. Zinsen auf freies Geld gibt es, je Bot mit „Zinsen
   erlauben …“.
6. ~~Setup-Skript der Umgebung~~ (gespeichert am 22.12.2026, vom Nutzer bestätigt).
7. Optional **Demo-Schlüssel von CoinGecko**: dann lassen sich Token-Liste und ETF-Katalog schnell neu erzeugen.

## 4. Technisch offen (ohne Auftrag), nach Nutzen

Erledigt in 1.60.0: Uniswap-V4-Suche ohne Zeitgrenze, Lücken im Pool-Finder (Seiten der DEXe, Gebühren-Pools von
Thena/KittenSwap, Fables ohne FABLES, Pool über die Adresse), Kopf des Reiters Pools, Startzeit, Fables-APR in der Web-App, SOL staken, gemessenes Ergebnis am Lern-Trader.

Erledigt in 1.61.0: Sparplan, Kurs-Order und Gas-Wächter auf Solana, Dollar auf Solana verzinsen (Jupiter Lend), Hinweis
auf bessere Solana-Pools, Token-Liste und ETF-Katalog vom 22.12.2026.

1. **Solana, Rest:** Der Pool-Wechsler zieht Solana-Positionen nicht von selbst um (nur Hinweis mit „Dort anlegen“); der
   Zins-Optimierer parkt dort nicht von selbst (nur „Verzinsen“ von Hand). Ernte-Bot: nicht geprüft, ob es dort
   Rewards abzuholen gibt.
2. **Weitere Chains:** Ertrag der Pools am Tag laut DefiLlama (22.12.2026, nur DEXe, die der Code ohne neues Modell
   könnte): Monad Uniswap V3 3,9 Tsd. $ (4,4 Mio. $ TVL), Sonic Shadow 1,7 Tsd. $, Linea Etherex 1,4 Tsd. $, Celo Uniswap
   V3 1,3 Tsd. $; Scroll nichts. Wenig gegen Base oder die Robinhood Chain; braucht je Chain RPC, Adressen, Fork-Test.
3. **Merkl „Subscribed“:** Kampagnen, bei denen man die V4-Position anmelden muss (sieben Pools mit TEL zu 100 $ am Tag).
4. **Web-App:** LUTE von Alandale nicht abholbar (Server ohne CORS, ohne eigenen Server nicht lösbar).
5. **Unichain:** Anteil des Protokolls an den Gebühren angenommen wie auf den anderen Chains (RPC in der Umgebung nicht frei).

## 5. Fehlende Prüfungen mit echten Verträgen

- Tausch über KyberSwap und Velora: nur Kurs und geprüfte Transaktion live, nie auf einem Fork ausgeführt (beide Hosts
  in der Umgebung nicht frei).
- Perps und Funding-Carry nur gegen eine nachgespielte Börse; Pool-Wechsler über Chains nur gegen nachgespieltes Relay.
- Browser: ob die App `evmUserModify` für ramses.xyz signiert.
- Thena-Bonus in der APR (Bonus gerade 0).

## 6. Entschieden, nicht bauen

Wartezeit bleibt 30 s (Nutzer, 21.12.2026); delta-neutrale Position, asymmetrische Range, Volatilitäts-Pause
(gemessen, kein Plus); Arbitrage/MEV, Sniping, Copy-Trading, Grid-Trading; Hydrex, Alien Base, Arrowfarm, Metric;
Uniswap-V4-Pools mit Hook-Rechten an den Beträgen; ETH/WETH-Pools. Seit 1.60.0 auch: V4-Pools mit Hook im Pool-Finder (die
erlaubten zahlen fast alle 1 bis 6 %), Trader Joe (27 Pools, 3,7 Mio. $ TVL, eigenes Modell), Logos aus `app.js`
auslagern (nur 40 ms).

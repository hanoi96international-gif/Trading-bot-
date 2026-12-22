# Offene Punkte (Stand 22.12.2026 abends, released ist 1.59.0)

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
6. **Setup-Skript der Umgebung** speichern (Vorschlag mit Bestätigung): spart jeder Session etwa 5 min Einrichtung.
7. Optional **Demo-Schlüssel von CoinGecko**: dann lassen sich Token-Liste und ETF-Katalog schnell neu erzeugen.

## 4. Technisch offen (ohne Auftrag), nach Nutzen

1. **Solana, Rest:** Wartezeit, Tageslimit, Range und Compound „automatisch“, SOL nachkaufen, „Range & APR“ und
   Positions-Schutz gibt es seit 1.58.0. Die anderen Bots (Sparplan, Kurs-Order, Pool-Wechsler, Zins-Optimierer,
   Ernte-Bot, Gas-Wächter) kennen Solana weiter nicht.
2. ~~**Rewards, die liegen bleiben**~~ (erledigt in 1.59.0): Camelot, QuickSwap, Pharaoh und Ramses haben an der Chain
   nichts, was der Bot nicht schon holt; offene Merkl-Rewards zeigt die Übersicht und holt sie ab. Übrig: Kampagnen auf
   Uniswap-V4-Pools, bei denen man die Position anmelden muss („Subscribed“, sieben Pools mit TEL zu 100 $ am Tag).
3. **Uniswap V4:** Positionssuche nur über die letzten Tage (Indexer fehlt); V4-Pools mit Hook nicht im Pool-Finder.
4. **Lücken im Pool-Finder:** PancakeSwap V3 auf der BNB Chain ohne Farm (DefiLlama führt sie nicht), Fables-Pools ohne
   FABLES (65 von 88), Thenas Pools ohne Farm (eigener Deployer), weitere Algebra-Integral-DEXe, Trader Joe (Liquidity
   Book), Pharaoh-Pools nur über das Paar zugeordnet.
5. **Daten veraltet:** Token-Liste des Swaps vom 16.12.2026, ohne WETH/WBTC/cbBTC und gebrückte Stablecoins (nur über
   die eingebaute Ersatzliste); ETF-Katalog vom 17.12.2026.
6. **Reiter Pools:** kompakteres gemeinsames Layout für Pools/Vaults/ETF (Suche mit Filter-Knopf, eine
   Kategorie-Leiste, entfernbare Filter-Chips), geplant seit 1.17.0.
7. **Leistung:** `app.js` 3,8 MB (Logos eingebettet), am Handy geschätzt 0,2–0,4 s Kompilieren beim Start.
8. **Web-App:** Fables staked APR (www.fables.fi ohne CORS, zeigt DefiLlamas Wert); LUTE von Alandale nicht abholbar
   (ohne CORS, ohne eigenen Server nicht lösbar).
9. **SOL-Staking** fehlt.
10. **Weitere Chains** (Linea, Scroll …): brauchen ihre RPCs in der Umgebung.
11. **Lern-Trader:** in der Messung (33 Coins, Tageskerzen) je Coin im Mittel −15 bis −17 %; prüfen, ob die Karte das
    deutlich genug sagt.

## 5. Fehlende Prüfungen mit echten Verträgen

- Vaults auf Ethereum (Fork hing beim ersten Tausch) und OP (ganzer Lauf fehlt).
- Tausch über KyberSwap und Velora: nur Kurs und geprüfte Transaktion live, nie auf einem Fork ausgeführt.
- Perps und Funding-Carry nur gegen eine nachgespielte Börse; Pool-Wechsler über Chains nur gegen nachgespieltes Relay.
- Browser: ob die App `evmUserModify` für ramses.xyz signiert.
- Thena-Bonus in der APR (Bonus gerade 0).

## 6. Entschieden, nicht bauen

Wartezeit bleibt 30 s (Nutzer, 21.12.2026); delta-neutrale Position, asymmetrische Range, Volatilitäts-Pause
(gemessen, kein Plus); Arbitrage/MEV, Sniping, Copy-Trading, Grid-Trading; Hydrex, Alien Base, Arrowfarm, Metric;
Uniswap-V4-Pools mit Hook-Rechten an den Beträgen; ETH/WETH-Pools.

# Neue Bot-Ideen, gemessen (21. bis 26.12.2026)

Auftrag: „weiter an den Bots arbeiten, weitere revolutionäre Ideen“. Gemessen mit einem eigenen LP-Simulator auf
Kerzen von Hyperliquid (Perps, BTC, ETH, SOL, HYPE). `candleSnapshot` gibt höchstens 5.000 Kerzen:

| Auflösung | Zeitraum | σ im Jahr (BTC / ETH / SOL / HYPE) |
|---|---|---|
| 5 min | 04.12.–21.12.2026 (17 Tage) | 93 / 87 / 100 / 104 % |
| 15 min | 30.10.–21.12.2026 (52 Tage) | 73 / 75 / 79 / 97 % |
| 1 h | 27.05.–21.12.2026 (208 Tage) | 49 / 59 / 65 / 86 % |

## Simulator (`lp.mjs`)

- Range ±w um den Preis (`[p(1−w), p(1+w)]`), Mathe einer konzentrierten Position (token0 = Coin, token1 = USD).
- Weg in einer Kerze: Eröffnung → nähere Spitze → andere Spitze → Schluss, gleiche Zeit je Teilstück, in Schritten
  von w/8 (so werden Verlassen der Range und Wartezeiten erkannt).
- Fester Einsatz je Abschnitt (nichts aufgezinst). Verlust eines Abschnitts = Wert beim Halten der Token vom Anfang des
  Abschnitts minus Wert der Position (der festgeschriebene Impermanent Loss); dazu je Rebalance Tausch (0,07 % des
  getauschten Werts: Gebühr des Pools und Slippage) und Gas (0,03 % des Einsatzes, etwa Arbitrum/Base bei 1.000 $).
- Gebühren nur im Bereich, entweder gleichmäßig oder „nach Volumen“ (APR × Volumen der Kerze / mittleres Volumen; das
  Volumen der Perps steht für das Volumen des Pools, Volumen und Schwankung hängen zusammen).
- Ergebnis linear in der APR: Netto = APR × F − Verlust. Break-even (BE) = Verlust / F = die APR, die eine Position
  braucht, um nur mit dem Halten gleichzuziehen.
- `compare.mjs` rechnet dasselbe auf einem Zufallsweg (ohne Rückkehr zum Mittel) mit gleicher Schwankung und
  Auflösung (feiner Weg in 30-s-Schritten, daraus Kerzen): Was dort an Vorteil herauskommt, liegt am Modell oder an
  gesparten Kosten; was in den echten Daten darüber hinausgeht, ist echte Rückkehr des Preises.

Aufrufe (Kerzen zuerst laden, `NODE_USE_ENV_PROXY=1` in der Sandbox):
`node fetch.mjs BTC,ETH,SOL,HYPE data`, dann `node compare.mjs BTC 15m`, `node table.mjs 15m`, `node run-cap.mjs`,
`node run-pause.mjs 1h`, `node run-res.mjs BTC` (die Skripte lesen `data/<COIN>-<int>.json`).

## 1. Wartezeit nach dem Verlassen der Range: lohnt sich bei engen Ranges

Die App rebalanced, wenn die Position `waitSeconds` (Standard 30 s) ohne Unterbrechung außerhalb war; kommt der Preis
vorher zurück, passiert nichts (`outOfRangeSince` in `src/rebalancer.ts`). Gemessen: Wartezeiten 30 s bis 4 h und
„erst k·w hinter dem Rand“.

**Break-even-APR, echte Daten gegen Zufallsweg** (Veränderung gegenüber sofort):

| | ±0,5 % | ±1,5 % | ±3,5 % |
|---|---|---|---|
| 15 min, 15-min-Kerzen | echt −31…−39 %, Zufall −14…−17 % | echt −23…−29 %, Zufall −2…−8 % | echt −23…+2 %, Zufall −7…+7 % |
| 1 h, 15-min-Kerzen | echt −42…−53 %, Zufall −17…−23 % | echt −25…−35 %, Zufall −6…−11 % | echt −24…+1 %, Zufall −1…+2 % |
| 1 h, 5-min-Kerzen | echt −48…−53 % | echt −36…−53 % | |
| 1 h, 1-h-Kerzen (208 Tage) | echt −25…−41 % | echt −26…−31 % | echt −10…−28 % |

Auf dem Zufallsweg spart Warten nur die Kosten der Rebalances (BE sinkt etwa um deren Anteil). In den echten Daten
sinkt der Break-even bei ±0,5–1,5 % zwei- bis viermal so stark: Nach dem Verlassen kehrt der Preis oft bald zurück
(Dochte, kurze Ausschläge), ein sofortiger Rebalance schreibt den Verlust dann fest und zahlt den Tausch.

**Netto bei realistischer APR** (15-min-Kerzen, % im Jahr; APR = 1×/1,5×/2× BE von 30 s; Auszug ±1,5 %):

| | 30 s | 30 s, 6 je Tag (Standard) | 15 min | 1 h |
|---|---|---|---|---|
| BTC, gleichmäßig | 0 / 551 / 1102 | 272 / 798 / 1323 | 323 / 851 / 1379 | 273 / 756 / 1239 |
| BTC, nach Volumen | 0 / 551 / 1102 | 211 / 706 / 1202 | 222 / 699 / 1176 | 115 / 520 / 925 |
| HYPE, nach Volumen | 0 / 1005 / 2011 | 190 / 928 / 1665 | 332 / 1160 / 1987 | 257 / 916 / 1575 |

Ergebnis:
- **15 min** ist in beiden Gebühren-Modellen und allen vier Coins nahe der Gewinnschwelle klar besser als 30 s. Gegen
  30 s mit dem Tageslimit 6 (das Limit wirkt bei ±0,5 % schon wie ein grobes Warten: etwa 6 Rebalances am Tag statt
  36) gewinnt 15 min bei ±0,5 % immer, bei ±1,5 % nahe der Gewinnschwelle; bei 1,5–2× BE mit Gebühren nach Volumen
  liegen beide gleichauf. Erst wenn die APR weit über der Gewinnschwelle liegt (2× BE) und die Gebühren mit dem
  Volumen schwanken, ist 30 s gleich gut oder leicht besser (Gebühren während der Wartezeit fehlen).
- Länger als 15 min (1–4 h) senkt den Break-even noch mehr, verliert aber bei Gebühren „nach Volumen“ zu viel
  Einnahme, sobald die Position gut verdient.
- Bei ±10 % kaum Unterschied (wenige Rebalances), dort uneinheitlich.
- **Enge Ranges brauchen enorme APR:** in den letzten 52 Tagen BE ±0,5 % 3.700–7.100 %, ±1,5 % 1.100–2.000 %,
  ±3,5 % 510–840 % (über 208 Tage ±0,5 % 1.500–4.400 %, ±1,5 % 500–1.570 %).

Nicht gebaut, **Entscheidung des Nutzers (21.12.2026): die Wartezeit bleibt bei 30 s** (er will schnelles
Rebalancen). Gefragt war: Standard-Wartezeit 15 min für Ranges bis ±3,5 % oder „Wartezeit automatisch“ (15 min nahe
der Gewinnschwelle, 30 s weit darüber; bräuchte σ und APR wie „Range automatisch“). Die Einstellung „Wartezeit“ gibt es schon je Position (0 bis 86.400 s). Bei engen Ranges und
langer Wartezeit kämen viele Meldungen „aus dem Bereich“/„wieder im Bereich“ (`notify` in `tick`); die müssten dann
seltener werden.

## 2. Volatilitäts-Pause: nicht eindeutig, nicht gebaut

Regel: Position auflösen und die Token halten, solange die Schwankung der letzten 6 bzw. 24 h über dem 1,5- bzw.
2-Fachen der letzten 7 bzw. 30 Tage liegt; wieder anlegen unter dem 1,1- bis 1,3-Fachen (`run-pause.mjs`, 1-h-Kerzen,
208 Tage). Mit gleichmäßigen Gebühren bei ±1,5 % an der Gewinnschwelle +30 bis +170 Punkte im Jahr; mit Gebühren nach
Volumen (die Gebühren sind gerade dann hoch, wenn es schwankt) −20 bis +125 und ab 1,5× BE meist schlechter als ohne
Pause; bei ±10 % auch mit gleichmäßigen Gebühren teils schlechter.
Hängt am Gebühren-Modell, kein beständiges Plus.

## 3. Tausch beim Rebalance über den besten Weg: gebaut (1.64.0)

Angebote vom 22.12.2026, eigener Pool gegen den besseren von KyberSwap und Velora, für 500 $ / 5.000 $ (mehr Ertrag in %):
Base cbBTC/USDC 0,07 / 0,45, WETH/USDC 0,037 / 0,23, AERO/cbBTC 0,03 / 0,29, ZEN/WETH 0,06 / 0,27, VELVET/USDC 0,2 /
0,98, USDT/USDC 0; BNB Chain ETH/USDT 0,03 / 0,18, USDC/WBNB (0,01 %) 0,09 / 1,0, USDT/WBNB 0,01 / 0,02; Polygon WBTC/USDC
0,13 / 0,40, USDC/WETH 0,25 / 1,9, WBTC/WETH 0,13 / 0,32, WETH/USDT 0,66 / 1,9, WPOL/USDT 0,03 / 0,89, LINK/WETH 0. Eine
enge Position tauscht je Rebalance etwa die Hälfte ihres Werts, bei bis zu 6 am Tag. Nicht gemessen: Arbitrum,
Avalanche, Uniswap auf Base (Drosselung bei GeckoTerminal). Auf Solana lief der Tausch schon vorher über Jupiter.

## 4. Ohne Tausch neu aufstellen (einseitige Range neben dem Preis): nicht gebaut

Nach dem Verlassen liegt alles in einem Token. Statt die Hälfte zu tauschen, legt man die neue Range (gleich breit)
direkt neben den Preis, sobald er ein Viertel der halben Breite weggelaufen ist. `reentry.mjs` (Hyperliquid),
`reentry-random.mjs` (Zufallsweg), `years.mjs` (Binance-Spot, 15 min, 2021 bis 2026, sechs Coins, je Jahr); Ergebnis
gegen konstant 50/50 Halten.

- **Break-even:** ±1,5 % und ±3,5 % in fast jedem Coin und Jahr 10 bis 29 % tiefer, ±10 % meist 5 bis 30 % tiefer (in 3 von
  36 Fällen höher), ±0,5 % 1 bis 25 % tiefer (AAVE 2021 höher). Auf dem Zufallsweg kein Unterschied: Der Vorteil ist
  echte Rückkehr des Preises.
- **Aber die Position ist seltener im Bereich** (±1,5 %: 75 statt 93 % der Zeit). Netto bei 1,5× BE, Gebühren **nach
  Volumen**: ±0,5 % fast immer schlechter, ±1,5 % meist schlechter (−300 bis +46 Punkte im Jahr), ±3,5 % bei BTC und ETH
  leicht besser (0 bis +57), bei AAVE und LINK meist schlechter, ±10 % meist leicht besser. Mit gleichmäßigen Gebühren ab
  ±1,5 % fast überall besser.
- Kein verlässliches Plus, gerade bei den engen Ranges, die der Nutzer fährt; ein gestakter Pool zahlt außerhalb der
  Range gar nichts. Dazu kämen Eingriffe in den Ablauf des Rebalance (Position ist direkt nach dem Anlegen außerhalb).

## 5. Portfolio-Trader: andere Regeln, nicht gebaut

`portfolio-varianten.ts` mit Tageskerzen von Binance ab 2018 (8 Coins der Vorauswahl ohne HYPE und 13 Coins, 0,3 %
Kosten, „Ruhig“; 2018 bis Mai 2021 hat die Regel nie gesehen, dort brachte sie 33 bzw. 37 % im Jahr bei 14 bzw. 16 %
Rückgang). Jeweils Ertrag im Jahr / größter Rückgang / Sharpe ab Juni 2021:

| Regel | 8 Coins | 13 Coins |
|---|---|---|
| heute (Schnitte 40/80/160, 2 %) | 10 / 24 / 0,72 | 11 / 26 / 0,71 |
| Donchian 20/60/120 | 7 / 14 / 0,70 | 8 / 15 / 0,67 |
| Donchian 5 bis 360 („Catching Crypto Trends“) | 4 / 16 / 0,49 | 6 / 15 / 0,56 |
| nur die 3 stärksten (60 Tage) | 13 / 34 / 0,59 | 16 / 48 / 0,67 |
| Depot auf 25 % Schwankung gesteuert | 15 / 25 / 0,86 | 16 / 23 / 0,85 |
| einfach fest das 1,5-Fache | 17 / 29 / 0,80 | 15 / 36 / 0,70 |

Die Steuerung auf eine Schwankung sah zuerst gut aus. Vorausschauend gerechnet (Schwankung der heutigen Ziele über
die letzten 30 Tage) bleibt davon nichts: 13 / 28 / 0,76 und 12 / 28 / 0,69, ab 2025 sogar schlechter (9 statt 13, 2 statt
6 % im Jahr). In 24 zufälligen Mischungen war die Sharpe nur 14-mal besser und nur 8-mal besser als mit dem festen
1,5-Fachen. Mehr Ertrag kommt also vom höheren Einsatz, das wählt man schon mit „Normal“.

## 6. Sparplan: mehr kaufen, wenn es billig ist: nicht gebaut

Wöchentlich dieselbe Summe gegen „doppelt unter dem 200-Tage-Schnitt, halb darüber“, „nur darüber“ und „vierfach nach
−15 % vom 30-Tage-Hoch“ (BTC, ETH, SOL, BNB, LINK; drei Zeiträume; liegen gebliebenes Geld zählt mit): Unterschiede ab 2021
von −5 bis +3 Punkten, 2018 bis 2021 meist schlechter. „Nur darüber“ ist fast immer schlechter. Feste Käufe bleiben.

## 7. HLP, der Vault von Hyperliquid: als Anlage gebaut (1.64.0)

`hlp.mjs` aus `vaultDetails` (Gewinn je Schritt durch mittleren Wert, Schritte von etwa 12 Tagen): 2023 ab Mai +39,5 %, 2024
+61,2 %, 2025 +16,8 %, 2026 +9,8 % (9,9 % aufs Jahr), ein Minus-Quartal (Q2 2026 −0,4 %), größter Rückgang 6,0 %. Funding-Carry
2026: 5,6 %, große Stablecoin-Vaults 4 bis 10 %. 4 Tage Sperre nach jeder Einzahlung, deshalb kein Bot, der hin und her
schiebt, sondern eine Karte zum Anlegen und Zurückholen.

## 8. Weitere geprüfte Ideen

- **Stablecoin-Paare als eigener LP-Bot** (DefiLlama, 22.12.2026): Paare in den DEXen der App über 300.000 $ TVL bringen
  im 30-Tage-Schnitt meist 5 bis 9 % (USDC/USDT Base 5,6 bis 15 %, Arbitrum 6,8 %, Polygon 8,9 %), also kaum mehr als
  ein Vault ohne Arbeit; höhere Werte haben Token mit Kursrisiko (reUSDe, EURC). Der Pool-Finder zeigt sie schon.
- **Arbitrage, Sniping, Copy-Trading, Grid:** wie früher abgelehnt.

## 9. Feste Zinsen über Pendle: nicht gebaut (22.12.2026)

Der Vault-Finder zeigt die Festzinsen (PT) schon („Festzins“) und öffnet Pendle im Browser. Kaufen in der App lohnt
nicht: Nach DefiLlama liegen von 13 Dollar-PTs über 1 Mio. $ zwölf auf Ethereum (teures Gas), einer auf Arbitrum (sUSDai
11,4 %), keiner auf Base oder der BNB Chain. Zinsen über 8 % zahlen nur PTs junger Herausgeber (sUSDfr 27,6 %, apyUSD
16,3 %, sUSDx 13,0 %, reUSDe 12,9 %); der bekannte sUSDe bringt fest 4,6 %. Die Morpho-Vaults der App bringen 6 bis 8 %
im 30-Tage-Schnitt, ohne Laufzeit. Nicht geprüft: Pendles eigene API (in der Umgebung nicht frei) und die Kosten eines
Kaufs.

## 10. Tauschkosten in „Range automatisch“: gebaut

`tauschkosten.ts` (hin und zurück über den besseren von KyberSwap und Velora, halber Verlust; 250 / 1.500 / 7.500 $):
WETH, cbBTC, WBTC, WBNB und WAVAX gegen Dollar 0 bis 0,014 %, ARB bis 0,08 %, AERO 0,05 bis 0,10 %, WETH auf Polygon 0,04
bis 0,06 %, WPOL 0,07 bis 0,16 %, CAKE 0,04 bis 0,19 %, VIRTUAL 0,04 bis 0,22 %. Solana über Jupiter: SOL, cbBTC und WETH
unter 0,03 %, JUP 0,06 bis 0,19 %. Angenommen hatte die Rechnung die Gebühr des eigenen Pools + 0,02 % (in einem
0,3-%-Pool also 0,32 %), damit kamen die Ranges dort zu breit heraus. Seither rechnet der Bot mit dem, was die Tausche
der Position bei ihren letzten Rebalances wirklich gekostet haben; vor dem ersten gilt die alte Annahme.

## 11. Verlust-Stop: welche Grenze, und wieder einsteigen? (24.12.2026)

`kerzen-laden.py data/hl.json` (Hyperliquid, 1 h, 208 Tage, 20 Coins), `node verlust-stop.mjs data/hl.json BTC,ETH,… r1.json` (vier Gruppen, r1 bis r4),
`verlust-stop-auswertung.py`. Position mit Rebalance (höchstens 6 am Tag, Tausch 0,1 %, Gas 0,03 %), 30 Tage ab 72 Startpunkten je Coin (sie
überlappen sich), in Dollar. In dem Zeitraum fielen mehr Starts (542) als stiegen (481). Auslösen genau an der Grenze: in Wirklichkeit später.
±3,5 %, Mittel / schlechteste 5 % / wie oft ausgelöst:

| | ohne | 5 % | 10 % | 15 % | 10 %, nach 3 Tagen wieder rein |
|---|---|---|---|---|---|
| APR gerade kostendeckend | +2,2 / −25,9 | +4,7 / −5,4 / 56 % | +4,2 / −10,4 / 38 % | +3,2 / −15,3 / 26 % | +2,7 / −24,5 |
| APR doppelt so hoch | +44,1 / +3,6 | +40,3 / −5,3 / 17 % | +43,0 / −10,2 / 7 % | +43,6 / −1,0 / 3 % | +44,4 / +3,5 |

±1,5 % und ±10 % zeigen dasselbe Bild. Der Stop kostet eine gute Position wenig (10 %: rund 1 bis 2 Punkte) und begrenzt eine schlechte. **Wieder einsteigen
nimmt den Schutz fast ganz weg: nicht bauen.** 5 % löst bei einer mittelmäßigen Position in mehr als der Hälfte der Monate aus; 10 % ist der bessere Standard.

## 12. Bleibt ein Pool, der sich nicht lohnt, so? Ja (24.12.2026)

`pools-laden.py` (braucht `data/llama.json` = yields.llama.fi/pools), `lohnt-sich.py`: 53 große Pools (Coin gegen Dollar), je Woche Gebühren-APR durch Verlust aus der Schwankung (σ²/8).
Von Woche zu Woche hängt die Zahl mit 0,82 zusammen (innerhalb eines Pools 0,57). Lag eine Woche in der schlechteren Hälfte, dann auch die vier
danach in 85 %; lag sie in der besseren, nur in 20 %. „Schlechter“ ist ein Vergleich der Pools: die aktive Liquidität von früher kennt die Quelle nicht.
Ein Wächter, der das eigene „Gegen nur halten“ der letzten Woche(n) liest, hätte also Vorhersagekraft.

## 13. Kleine Pools brechen ein (24.12.2026)

Zufällige 120 von 387 Pools auf Solana und Base mit 30.000 bis 1 Mio. $ und mindestens einem kleinen Token: 25 (21 %) verloren in 90 Tagen mindestens einmal
über die Hälfte ihres Geldes an einem Tag (33 Fälle, 7 davon nach einer Woche wieder da). Nur Pools, die es noch gibt: In Wirklichkeit sind es mehr. Die App
prüft „Fast leer“ im Pool-Finder und vor dem Anlegen, aber nicht bei Positionen, die schon laufen.

## 14. Schwankung fehlt bei den meisten EVM-Pools (24.12.2026)

`PairVolatility` kennt nur Coins mit Markt auf Hyperliquid. Von 1.990 EVM-Pools über 50.000 $ fehlt sie bei 1.521 (Aktien, Euro-Token, wstETH, kleine Token): keine
Netto-APR, und „Range automatisch“ nimmt still die Breite vom Start. Auf Solana kommen die Kerzen von GeckoTerminal.

## 15. Orders ohne laufendes Handy (24.12.2026, nur Doku gelesen)

CoW Swap: Limit-Orders ohne Gas beim Aufgeben, TWAP nur mit Safe; Stop-Loss für eine normale Wallet nicht belegt. Jupiter Trigger v2: Das Geld liegt in einem von
Privy verwahrten Konto, nicht in der eigenen Wallet. Nichts davon gebaut.

## 16. Welche Breite lohnt sich wirklich? Die Bücher von 81 Pools auf Base (24.12.2026)

`pool-buecher.ts` liest aus alten Blöcken einmal am Tag Gebühren je Liquidität (`feeGrowthGlobal`), Rewards des Gauges, Liquidität (200 Tage, etwa 40 s über
`mainnet.base.org`). `range-breite.mjs <Kapital> <Wochen> <Positionen> <kleinste aktive Liquidität>` spielt jede Breite auf Stundenkerzen durch (Rebalance nach 1 min
außerhalb, höchstens 6 am Tag, Tausch 0,04 % bei großen, 0,15 % bei kleinen Coins, Gas 0,35 $, eigene Liquidität verdünnt), der bessere Weg aus Gebühren und Staken.
Kontrolle: Gebühren von WETH/USDC 0,3 % in 200 Tagen 41,3 Mio. $ aus den Büchern, 43,7 Mio. $ bei DefiLlama. **Base macht seit dem 05.11.2026 alle 0,2 s einen Block
(vorher 2 s): nie Blöcke zählen, immer Zeitstempel lesen** (der erste Versuch war deshalb zehnfach falsch; die App misst die Blockzeit selbst).

27 Wochen, 1.000 $ je Position, gegen Halten derselben Token, aufs Jahr:

| fest ±1,5 % | ±3,5 % | ±5 % | ±10 % | ±20 % | ±35 % | ±50 % | automatisch bis 20 % (heute) | automatisch bis 50 % |
|---|---|---|---|---|---|---|---|---|
| −163 % | −89 % | −76 % | −43 % | −19 % | −9 % | −4 % | −16 % | −1 % |

Nur Pools ab 20 Mio. $ aktiver Liquidität: −86, −46, −49, −32, −16, −9, −5, −14, −4 %. In 79 % der Fälle nahm „automatisch“ die breiteste erlaubte Range. In denselben
Pools war automatisch gegen fest ±5 % je Woche 1,1 bis 1,7 % besser (t 4,8 bis 6,8). **Vorschlag: `AUTO_RANGE_WIDTHS` um 35 und 50 erweitern.** Im Schnitt schlägt keine
Breite das Halten; einzelne Pools und Wochen schon. Nicht gemessen: Solana, andere Chains, Token ohne Markt auf Hyperliquid.

## 17. LP-Autopilot (sucht sich jede Woche selbst die besten Pools): nicht verlässlich

`lp-autopilot.mjs`: die drei Pools mit der besten geschätzten Netto-APR der Vorwoche, Range automatisch. Je nach Einstellung +56, +36 oder −18 % im Jahr gegen Halten, t höchstens
1,2: Zufall nicht ausgeschlossen. Nach der höchsten APR gewählt und fest ±5 %: −69 bis −81 %.

## 18. Funding-Carry mit Aktien und Gold: lohnt nicht

`aktien-funding.py`, 120 Tage auf Hyperliquid (xyz), aufs Jahr: NVDA 7,3, GOOGL 7,8, Gold 7,0, Silber 7,5, MU 8,0, TSLA 5,8, S&P 500 2,9, AAPL 0,9 %; BTC 8,2, HYPE 9,7 %. Auf das ganze
Kapital bleibt davon etwa die Hälfte bis zwei Drittel, vor Kosten: nicht mehr als ein Vault, mit mehr Risiko.

## 19. Eigener Korb aus S&P 500, Gold und BTC: sinnvoll als Bequemlichkeit

`korb.py` (Monatsmittel, S&P 500 mit Dividenden, 0,3 % Kosten), ab 2018, Ausgleich ab 5 Punkten Abweichung: 60/20/20 18,9 % im Jahr bei 29 % Rückgang, 50/20/10 und 20 % Zinsen 14,2 % bei
19 %, nur S&P 500 13,3 % bei 19 %. Das Plus kommt von BTC und muss sich nicht wiederholen; Monatsmittel zeigen Rückgänge zu klein. Ein Sparplan, der immer das zu Kleine kauft, bringt
gleich viel wie feste Anteile (2,41- gegen 2,40-fach), hält aber die Anteile ohne Verkauf.

## 20. Geld arbeitet bis zum Kauf: lohnt sich, Vorschlag (26.12.2026)

Der Sparplan und die Kauf-Order lassen ihr Geld im Wallet liegen, der Zins-Optimierer parkt es, holt es aber nicht zurück, wenn der Sparplan kaufen will. `warten.py`: Vaults
ohne Sperre im 30-Tage-Schnitt auf Base 4,4 bis 5,0 % (Morpho, 40 bis 400 Mio. $), Arbitrum 4,8 %, Solana 3,8 bis 4,0 % (Jupiter Lend), Avalanche 3,1 %, BNB Chain und Polygon 1,7 bis 3,0 %.
Beispiel: 2.600 $ für ein Jahr zu 50 $ je Woche warten im Schnitt mit 1.300 $, das sind auf Base rund 58 $ im Jahr; 52-mal abheben kostet dort zusammen etwa 1 bis 2 $ Gas.
Kein neuer Bot, sondern ein Schalter an Sparplan und Kauf-Order („Rest im Vault parken“). **Gebaut in 2.3.0** („Geld arbeitet bis zum Kauf“, `park.ts`): Der Bot holt so viel auf einmal, wie Gas und
entgangener Zins es günstig machen, und lässt das Geld liegen, wo beides zusammen mehr kostet als der Zins bringt (etwa kleine Beträge auf Ethereum).

## 21. Steuer-Wächter (Deutschland): sinnvoll, aber die Rechtslage ist im Fluss (26.12.2026)

`steuer.py` (braucht `steuer_px.py`, Tageskurse aus coinmetrics/data und Hyperliquid): 50 $ je Woche; am 20.12. alle Teilkäufe unter einem Jahr, die mehr als 3 % im Minus sind, verkaufen und
sofort zurückkaufen (0,3 % je Tausch). Verbuchter Verlust in Prozent der Einzahlungen des Jahres:

| | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 | Schnitt |
|---|---|---|---|---|---|---|---|---|---|---|
| BTC | 43 | 13 | 0 | 8 | 61 | 0 | 0 | 14 | 69 | 23 |
| ETH | 65 | 26 | 0 | 1 | 42 | 0 | 2 | 14 | 55 | 23 |
| ADA | 66 | 39 | 0 | 18 | 88 | 0 | 1 | 51 | 78 | 38 |

LINK 22, AAVE 30. Etwas wert ist das nur, wenn im selben Jahr (oder später) Gewinne derselben Art anfallen, etwa aus den Tauschen der Positionen. Die Jahresfrist der zurückgekauften Coins beginnt neu.
**Recht:** Nach § 23 EStG sind Gewinne nach einem Jahr heute steuerfrei. Ein Entwurf des Finanzministeriums vom 30.09.2026 will das für Coins ändern, die ab dem 01.01.2027 gekauft werden (25 % wie bei Aktien,
Älteres bliebe wie bisher). Er war Mitte Dezember 2026 nicht im Kabinett; die Quellen widersprechen sich beim Stand (nur Suchergebnisse gelesen, die Seiten selbst sind in der Sandbox gesperrt). Kommt er so,
verlöre ein Rückkauf im neuen Jahr den Schutz der alten Coins: Ein Bot, der von selbst verkauft und zurückkauft, wäre dann schädlich. Deshalb höchstens ein **Hinweis**: „in 12 Tagen steuerfrei“ vor einem
Verkauf und im Dezember die Liste der Teilkäufe im Minus. **Beides gebaut in 2.3.0** (`tax-hint.ts`), nur als Hinweis; Fonds- und Aktien-Token bleiben außen vor, weil dort die Jahresfrist nicht gilt.

## 22. Rotation zwischen BTC, ETH, Gold und Dollar: nicht bauen (26.12.2026)

`rotation.py`: jede Woche der stärkste nach dem Schwung von 30, 90 und 180 Tagen, sonst Dollar mit 4 %, 0,3 % je Tausch. September 2020 bis Dezember 2026 sieht es gut aus (41 % im Jahr gegen 26 % bei BTC), aber mit
66 % Rückgang, und je nach Wochentag des Wechsels 31 bis 45 %. Ohne den Anstieg von 2020/21 (ab Januar 2022) bleiben 2,6 % im Jahr, mit nur BTC und Gold 14,4 %, genau so viel wie Gold allein (14,6 %). Der
Portfolio-Trader hat bei ähnlichem Ertrag weniger als halb so viel Rückgang.

## 23. Aktien-Token am Wochenende (zu billig am Sonntag, Verkauf am Montag): nicht bauen (26.12.2026)

`wochenende-laden.py`, `wochenende.py`: 800 Fälle an 29 Wochenenden (Aktien-Perps auf Hyperliquid). Was zwischen Freitag und Sonntagabend läuft, sagt nichts über den Montag (Steigung 0,14 ± 0,48). Nach einem Minus von 1 % kam im
Schnitt +1,4 %, aber nur in 54 % der Fälle und mit t 1,7 an 15 Wochenenden: Zufall nicht ausgeschlossen. Dazu Tauschkosten der Token.

## 24. Positionen nur zu bestimmten Zeiten: nicht bauen (26.12.2026)

`zeitfenster.py`: 17 große Pools, 209 Tage. Am Wochenende sinken die Gebühren (0,68-fach) etwas stärker als die Schwankung (0,73-fach): Gebühren je Verlust 0,83-fach. An Werktagen von 16 bis 20 Uhr UTC ist der
Umsatz je Schwankung am höchsten (1,4- bis 1,8-fach, Perps). Beides ist zu klein: Jeden Tag auf- und zumachen kostet schon bei 0,1 % je Tausch rund 36 % im Jahr.

## 25. JLP (Korb der Jupiter-Börse mit Gebühren): als Token zum Sparen, kein Bot (26.12.2026)

`jlp.py`, ein Jahr: JLP −25 %, BTC −43, ETH −46, SOL −50 %. Es läuft wie 44 % SOL, 11 % ETH, 10 % BTC und der Rest Dollar; dazu 8,7 ± 7,6 % im Jahr aus den Gebühren. Größter Rückgang 37 %. Kaufen lässt es sich schon
heute mit dem Sparplan (Chain Solana, Token-Adresse).

## 26. Paare, die fast gleich laufen (wstETH/WETH, JitoSOL/SOL, cbBTC/WBTC): nicht bauen (26.12.2026)

`korreliert.py`: 30-Tage-Schnitt im Median 5,0 % (ETH, 5 Pools, fast alle auf Ethereum), 1,7 % (SOL, 5), 2,1 % (BTC, 15). SOL staken bringt 5,0 %, ohne Range und ohne Rebalance.

## Bekannt aus früheren Messungen (CLAUDE.md, Liste G)

Delta-neutral (Short auf Hyperliquid): nicht gebaut. Asymmetrische Range nach Trend: nicht gebaut. Range-Optimierer,
Pool-Wechsler (auch über Chains), Compound nach Gas: gebaut.

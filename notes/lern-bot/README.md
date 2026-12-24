# Lern-Trader: was wirklich hilft (24.12.2026)

Auftrag: „Lern bot muss aus seinen Fehlern lernen … die Zyklen besser analysieren und mehr Wissen aneignen“. Erst gemessen, dann gebaut (1.70.0).

Daten: `laden.py` (Hyperliquid, Tageskerzen von 60 Coins ab August 2020), dazu Tagespreise von CoinMetrics (GitHub, `csv/<coin>.csv`) für 20 ältere Coins ab 2010.
Ordner `data/` anlegen, Skripte von dort bzw. hier starten. Der Zeitraum ab Juli 2024 blieb bei der Auswahl außen vor (zurückgehalten).

## 1. Aus 344 bekannten Einstiegen auswählen: verliert, egal wie gelernt wird

`basis.ts` (512.000 Trades aller Varianten auf 60 Coins), `wf.py`, `sel.py`. Je Trade nach 0,6 % Kosten im Mittel −0,5 % (bis 06/2024) und −1,8 % (danach). Vorausschauend ausgewählt, je Coin im Mittel
(bis 06/2024 | ab 07/2024): gemeinsames Wissen aller Coins −27 | −39 %, mit Bitcoins Zyklus −39 | −43 %, mit BTC- und Coin-Trend −34 | −48 %, acht Marktlagen −27 | −47 %, mit Fehlerfilter
(Regression auf 12 Merkmale) −18 | −11 %, nur wenn BTC über 200 Tagen −10 | −33 %. Nicht noch einmal versuchen.

## 2. Investiert sein nach Marktphase: im Plus

`phase.py`, `phase2.py` (Anteil), `phase3.py` (klarer Ein- und Ausstieg), `phase4.py` (Stopps, Filter). Große Coins, je Jahr im Mittel, 2015–20 | 2021–06/24 | ab 07/24:

| Regel | 2015–20 | 2021–06/24 | ab 07/24 |
|---|---|---|---|
| Halten | +108 | +37 | −12 % |
| Trend 40/80/160 anteilig | +113 | +47 | +10 % |
| × Bitcoins Trend, Schwankung bei 60 % gedeckelt | +64 | +39 | +11 % (Sharpe 1,55 / 1,12 / 0,67) |
| **rein 2/2, raus 1/0 (gebaut)** | +83 | +51 | +20 % |
| rein 3/2, raus 1/0 | +85 | +54 | +18 % |
| rein 2/2, raus 1/1 | +54 | +43 | +14 % |

Alle Nachbarregeln liegen nah beieinander: Die Zahlen hängen nicht an einer glücklichen Einstellung.

## 3. Aus Fehlern lernen

- **Nach Verlusten halbieren** („Fehlerbremse“): schlechter in allen drei Zeiträumen (große Coins +25 | +24 | +3 statt +64 | +39 | +11 %).
- **Engere Stopps:** 15 % −1 bis −7 Punkte, nachlaufend 25 % kostet 2021–24 45 Punkte im Jahr. Deshalb nur ein Notstopp bei 30 %.
- **Gelernter Filter** (Regression auf 11 Merkmale früherer Trades): kein Unterschied.
- **Phase nur, wenn sie bisher etwas brachte:** kein Unterschied, schadet nicht. Gebaut als Bremse und Anzeige.
- **Gegenmittel je Ursache** (`tryRemedy`, an 60 Coins, Punkte im Jahr, erste/zweite Hälfte): Fehlstart → erst ab 3 Schnitten −0,9/−0,2; Gewinn abgegeben → nachlaufender Stopp −11,5/+1,4; Bitcoin → früher raus
  −3,3/−0,3; Kurssturz → 15 %-Stopp −1,0/0,0. Alle abgelehnt; seit 2022 monatlich nachgespielt wurde nie eins übernommen.

## 4. Im Code der App

`runCycle` an 60 Coins: große im Mittel +24 %, Median +14 % im Jahr (Halten +6 / +2 %), 11 von 13 besser als Halten, größter Rückgang im Mittel 61 %; alle 60 im Mittel +8 %, Median −1 % (Halten −31 / −41 %). Gegen den
alten Lern-Trader auf denselben Fenstern: +12 statt −18 % im Mittel, Median gleich (−15 %), 25 statt 5 Coins im Plus, bei 34 von 60 besser. Der Rückblick ergibt für 5 von 60 Coins Level Trader, 25 Lehrling.
Nicht enthalten: Coins, die es nicht mehr gibt.

`wissen.ts` schreibt `src/trading/knowledge-data.ts` (Startwissen) neu; bei einem Release mit neueren Daten ersetzt es das auf dem Handy Gelernte.

# Portfolio-Trader: reicht eine Prüfung am Tag? (18.12.2026)

Frage des Nutzers: „Ist eine Tageskarte um 01:01 wirklich genug? Was ist, wenn sie mitten am Tag einen super Einstieg
ergibt?“ (gemeint ist der Portfolio-Trader: Er rechnet die Signale einmal am Tag, kurz nach Tagesende,
`dayStart + DAY_MS + CANDLE_SETTLE_MS`, also gegen 01:01 Ortszeit).

## Messung

`intraday.ts` rechnet die Regel der App (`portfolioSignals`, Band `REBALANCE_BAND`, Kosten je Seite) über 4-h- und
1-h-Kerzen von Hyperliquid, für die 9 Coins der Vorauswahl (BTC, ETH, BNB, AVAX, HYPE, LINK, AAVE, UNI, PAXG):

- **daily**: wie die App, eine Prüfung am Tagesende.
- **bar**: Prüfung am Ende jeder Kerze (alle 4 h bzw. jede Stunde); der laufende Tag zählt mit dem Kurs jetzt als
  Tagesschluss.
- **buyOnly**: wie bar, aber im Tag nur kaufen bzw. aufstocken; verkauft wird nur am Tagesende.

Kerzen laden: `NODE_USE_ENV_PROXY=1 node notes/portfolio-intraday/fetch.mjs BTC ETH BNB AVAX HYPE LINK AAVE UNI PAXG`
(schreibt `candles-1d.json`, `candles-4h.json`, `candles-1h.json` ins aktuelle Verzeichnis, etwa 4 MB, nicht im Repo),
dann `COST=0.003 npx tsx notes/portfolio-intraday/intraday.ts <verzeichnis>`. Hyperliquid liefert 4-h-Kerzen ab
2024-09-06 und 1-h-Kerzen ab 2026-05-24 (je 5000 Stück); HYPE gibt es ab 2024-12-05, PAXG ab 2025-03-27.

Prüfung des Nachbaus: daily rechnet fast wie der Rückblick der App (4 h, Ruhig: 33,2 % gegen 33,0 %; Normal: 46,0 % gegen
46,6 %).

## Ergebnis (Ergebnis in %, Rückgang in Klammern, Zahl der Änderungen)

Mit 0,3 % Kosten je Seite (wie der Rückblick der App), Dateien `ergebnis-kosten-0.3.txt`:

| Zeitraum | Risiko | daily | bar | buyOnly |
|---|---|---|---|---|
| 4 h, 2024-09-07 … 2026-12-18 | Ruhig | **33,2** (17,4) 591 | 22,8 (20,9) 1290 | 29,8 (19,2) 854 |
| 4 h | Normal | 46,0 (25,1) 635 | 42,5 (26,6) 1384 | **47,7** (26,1) 917 |
| 1 h, 2026-05-25 … 2026-12-18 | Ruhig | **7,7** (14,5) 105 | 3,1 (14,9) 452 | 5,3 (14,8) 179 |
| 1 h | Normal | 10,3 (17,5) 109 | 8,5 (17,8) 462 | **10,8** (17,8) 188 |

Ohne Kosten (`ergebnis-kosten-0.txt`):

| Zeitraum | Risiko | daily | bar | buyOnly |
|---|---|---|---|---|
| 4 h | Ruhig | 43,5 (16,5) | 44,5 (19,1) | 44,5 (18,0) |
| 4 h | Normal | 59,5 (24,1) | **72,0** (24,5) | 67,4 (24,8) |
| 1 h | Ruhig | 9,1 (14,2) | 8,9 (13,4) | 7,7 (14,4) |
| 1 h | Normal | 11,9 (17,2) | 14,8 (16,4) | 13,4 (17,3) |

## Schluss

- Öfter prüfen verdoppelt bis vervierfacht die Zahl der Käufe und Verkäufe. Ohne Kosten bringt es bei „Normal“ etwas
  (4 h: +12,5 Punkte), bei „Ruhig“ nichts. Mit 0,3 % je Seite fressen die Kosten den Vorteil auf: daily ist bei
  „Ruhig“ klar besser (+10,4 Punkte gegen bar), bei „Normal“ ebenfalls besser als bar.
- buyOnly (im Tag nur kaufen) ist bei „Normal“ knapp besser (+1,7 bzw. +0,5 Punkte), mit etwas größerem Rückgang, bei
  „Ruhig“ schlechter (−3,4 bzw. −2,4). Das ist kein belastbarer Vorteil.
- Ein „super Einstieg mitten am Tag“ ist für eine Trendregel mit 50/100/200-Tage-Schnitten meist Rauschen: Ein Kurs,
  der im Tag über den Schnitt springt und abends wieder darunter liegt, kostet zweimal Gebühren.
- **Entscheidung:** Die Regel bleibt bei einer Prüfung am Tag. Neu messen, wenn die Kosten je Tausch deutlich unter
  0,3 % liegen (geschätzt, nicht gemessen: große Coins auf L2 eher 0,05 bis 0,1 %): Dann wäre „Normal“ mit Prüfung alle 4 h einen zweiten Blick
  wert (der 1-h-Zeitraum ist mit 7 Monaten zu kurz).

# APR aller Pools auf dem Prüfstand

Auftrag des Nutzers vom 22.12.2026: „Für alle Pools die apr auf den Prüfstand stellen“, „Für wirklich alle Pools“. Hier stehen die
Messungen. Angefangen ist nur Meteora.

## Anlass: SQQQ/SOL auf Meteora (22.12.2026, 23:30 UTC)

- Die App zeigte 1.121 % APR für 24 h und bei „APR je Range“ 14.383 % für ±0,5 %.
- DefiLlama zählte 12.857 $ im Pool. Auf der Chain lagen in den Bins um den Preis etwa 60 $ (je Bin 0,80 $). Die ganzen Bestände
  des Paars (`EMsjw3FRZ6x7hFAzTgoZ53H7Xk3y64Sai5GGhDq9PU5L`) sind noch nicht gelesen.
- Gerechnet war richtig: 395 $ Gebühren des letzten Tages, geteilt mit der Liquidität von jetzt. Nur hatte die Gebühren Geld
  verdient, das inzwischen abgezogen war. Solche Zahlen sind nicht erreichbar.
- SQQQ/USDC: 1.015 $ auf der Chain statt 11.136 $.

## Meteora: Wie viel von DefiLlamas TVL ist noch da?

`meteora-bestand.ts`: die 260 Pools ab 10.000 $ TVL mit der höchsten Gebühren-APR (von 112.266 % bis 28 %), Paare über Bin-Schritt
und Gebühr auf der Chain gefunden, Bestände zu Jupiters Kursen. Gelesen 256, nicht gefunden 4 (22.12.2026).

| Pools nach APR | unter 50 % da | unter 10 % da |
|---|---|---|
| oberste 20 | 10 | 7 |
| oberste 50 | 29 | 17 |
| oberste 100 | 41 | 24 |
| alle 256 | 51 | 32 |

29 von 256 hielten unter 1.000 $, 3 mehr als das Doppelte. Die ersten 25 der betroffenen Pools waren alle erst 1 bis 5 Tage alt.

Der öffentliche Solana-Knoten bremst: Der erste Lauf brauchte 20 s, ein zweiter kurz danach war nach 80 s noch nicht fertig.

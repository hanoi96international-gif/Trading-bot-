# APR aller Pools auf dem Prüfstand

Auftrag des Nutzers vom 22.12.2026: „Für alle Pools die apr auf den Prüfstand stellen“, „Für wirklich alle Pools“. Hier stehen die
Messungen: Meteora (22.12.2026), dann TVL, Volumen und Gebühren aller Pools (23.12.2026, weiter unten).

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

## Alle Pools: TVL, Volumen, Gebühren (23.12.2026, etwa 06:15 UTC)

Die Liste des Pool-Finders kommt aus `app-liste.ts` (mit den Klassen der App gebaut, 5.854 Pools, 58 s). Dagegen stehen die
Bestände an der Chain zu den Kursen der App und DexScreener (`vergleich-evm.ts`, 110 s), bei Solana die APIs von Raydium und
Orca (`vergleich-solana.py`) und die Chain (`meteora-bestand.ts`).

- **EVM:** 3.371 von 3.760 Pools gelesen, 2.773 mit Beständen, 2.630 bei DexScreener. Bei fast allen DEXen und Chains stimmen TVL
  und Volumen im Mittel (Median 1,00 bis 1,07). Die Ausnahmen:
  - **Uniswap V3 auf Avalanche:** DefiLlamas TVL im Median 2,69-mal zu hoch, 26 von 39 Pools mehr als 1,5-fach daneben
    (WAVAX/USDC 3,6 Mio. $ statt 1,06 Mio. $, APR 9,5 % statt etwa 31 %). **HyperSwap V3** im Median 3,64-mal zu hoch.
  - 154 Pools halten weniger als 80 % des gezählten TVL, 67 weniger als die Hälfte; 43 der 154 handeln trotzdem über 1.000 $ am
    Tag. Ein Unterschied heißt also nicht, dass Geld abgezogen wurde.
  - **Uniswap V4 auf der Robinhood Chain:** DefiLlamas Volumen ist im Median 0,36 von DexScreeners (26 von 31 mehr als doppelt
    daneben), KyberSwaps stimmt.
  - **Ramses V3 (GeckoTerminal):** gerechnet war mit der Gebühr im Namen des Pools. PONS/WETH heißt „1%“ und nimmt an der Chain
    0,1 %: 1.939 % statt 190 %.
  - **196 Uniswap-V4-Pools** der Liste gibt es ohne Hook nicht (Ethereum 80, Base 76, Robinhood 17, BSC 15, Arbitrum 4, Polygon 3,
    Avalanche 1).
  - **Aero:** manche Einträge zeigten DefiLlamas TVL, obwohl die Chain gelesen war (WETH/VVV 4,7 statt 2,5 Mio. $).
- **Raydium und Orca:** TVL im Median 1,00, Volumen 1,08 bzw. 1,01. Raydiums API selbst nennt für 69 Pools mit erfundenen Token
  zweistellige Millionen TVL. DefiLlamas Gebühren-APR ist dort Volumen mal ganze Gebühr (Median 1,000 bei 523 und 200 Pools);
  das Protokoll behält 16 bzw. 13 %. Bei den EVM-DEXen und Meteora ist dessen Teil schon abgezogen.
- **Meteora:** 51 von 256 unter der Hälfte, 32 unter 10 %; von den ersten 100 nach APR 42 unter der Hälfte. DefiLlamas Volumen
  ist dort alt (BROK/SOL 1,9 Mio. $ gegen 525 $, SQQQ/USDC 567.802 $ gegen 1.948 $).

**Die Regel dazu** steht in `src/pool-check.ts`; `regel-probe.ts` rechnet sie über die Messung: 3.406 Pools, 585 berichtigt, davon
80 „fast leer“ (48 Meteora, 32 EVM), 173 mit höherer APR, 332 mit niedrigerer oder gleicher. Zwei Fälle haben die Schwellen
gesetzt: ORE/GLDX (DexScreener nennt 30 Mio. $ am Tag, in den letzten 6 Stunden nichts: zählt nicht) und AERO/USDC auf Uniswap V3
(DefiLlama 103.517 $, Chain 3.534 $, Handel wie gemeldet: falsch gezählt, nicht geleert).

**Grenzen:** Die Knoten von HyperEVM und der Robinhood Chain haben einen Teil der Abfragen abgelehnt. X Layer kennt DexScreener
nicht, zu Uniswap V4 auf Arbitrum und Polygon kam nichts.

## Uniswap V4: Wessen TVL stimmt? (23.12.2026, `v4-bestand.ts`)

Bei V4 liegt das Geld aller Pools in einem Vertrag, kein Guthaben nennt den Bestand eines Pools. Aus der Liquidität an jedem Tick
lässt er sich ausrechnen (16 Pools auf Base und der Robinhood Chain, Tick-Abstand ab 10):

| Quelle | Pools | TVL der Quelle / ausgerechnet |
|---|---|---|
| DexScreener | 16 | 0,99 bis 1,04, zwölf davon 1,00 |
| DefiLlama | 6 | viermal 1,00, dazu 0,93 und 1,29 |
| KyberSwap | 10 | 0,31 bis 76, nur eins unter 10 % daneben |

Deshalb gilt in der App bei V4 DexScreeners TVL als Bestand (`checkedPool`).

## Rewards und Ø 30 Tage (23.12.2026, `vergleich-rewards.ts`)

Rewards in Dollar je Jahr, DefiLlama gegen die Rate an der Chain:

| DEX | Median DefiLlama/Chain | mehr als 1,5-fach daneben |
|---|---|---|
| Aero (alle Chains) | 1,00 | 7 von 231, alle klein: DefiLlamas letzter Wert war dort bis zu 6 Tage alt |
| Blackhole, Thena, Supernova, KittenSwap | 1,00 (0,98 bei KittenSwap) | 0 von 26 |
| Hybra | 1,29 (die App zählt rHYBR zu 80 %) | 1 von 9: HYBR/WHYPE 168.401 $ statt 2.292 $ |
| Pharaoh | 4,06 | 3 von 4 |
| Ramses auf HyperEVM | 3,04 | 12 von 13 |

- Pharaoh und Ramses an den Gauges nachgelesen: Die Rate mal eine Woche ist genau die Menge, die der Gauge für diese Woche
  führt, die Wochen davor liegen in derselben Höhe, und außer PHAR bzw. RAM zahlt er nichts. DefiLlama nennt also falsche
  Rewards. Auch die Gebühren: ZAMA/USDC 1.006 % APR, wo die ganze Tauschgebühr 58 % wäre.
- **Anteil der Positionen an der Gebühr** (Ramses V3, `slot0.feeProtocol` in Millionsteln): 0 % in den Pools mit vielen Rewards
  (alle großen auf Avalanche), 50 % oder 75 % in den anderen. Auf der Robinhood Chain 75 % bei 15 und 50 % bei 5 Pools
  (SPCX, LLY, QQQ, GOOGL, COST gegen USDG): Dort zeigte die App die Hälfte zu viel.
- **Merkl:** 30 Pools, gezeigte APR zu „Rewards je Tag × 365 / TVL“ im Median 1,15. Merkl teilt durch die Liquidität, die es
  zählt, nicht durch das ganze TVL (SPY/HIMS 190 % gegen 67 %).
- **Ø 30 Tage:** 80 von 2.762 Pools gegen das einfache Mittel aus DefiLlamas Tagesverlauf: Median 0,99, vier mehr als 1,5-fach
  daneben; bei allen vieren liegt das Mittel des Verlaufs weit über seinem Median (einzelne sehr hohe Tage).

## „APR je Range“ gegen die Bücher der Pools (23.12.2026, `range-gegen-kette.ts`)

Ein V3-Pool führt selbst mit, wie viel Gebühren je Liquidität anfielen (`feeGrowthGlobal`). Der Unterschied über 24 Stunden ist
genau das, was eine Position von ±3,5 % verdient hat, die den ganzen Tag in der Range war. Dagegen die Zahl der Karte (Gebühren des
Tages durch die Liquidität am Preis von jetzt, 1.000 $ dazu): **Median Karte/Buch 0,98 über 23 Pools** auf Base, OP Mainnet,
Unichain und Avalanche (Uniswap, PancakeSwap, SushiSwap), 19 davon zwischen 0,75 und 1,25. Die größten Abweichungen (0,62 bis
1,92) sind Pools, in denen sich die Liquidität am Preis über den Tag stark ändert.

- Nicht ging es auf Ethereum, BNB Chain, Arbitrum, HyperEVM und der Robinhood Chain: Deren freie Knoten geben den Stand von
  gestern nicht heraus.
- Nicht dabei: Uniswap V4, Algebra-DEXe, Solana und die Zeile „Gestaked“ von Aero.

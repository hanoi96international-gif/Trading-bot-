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
80 „fast leer“ (48 Meteora, 32 EVM), 173 mit höherer APR, 332 mit niedrigerer oder gleicher (Stand 1.66.1; seit 1.66.2 637 berichtigt, 91 „fast leer“). Zwei Fälle haben die Schwellen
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

## „APR je Range“ auf allen Chains und DEXen (23.12.2026, Auftrag „Überall nachrechnen, die Werte müssen stimmen!“)

Ein Pool führt selbst mit, wie viel Gebühren je Liquidität anfielen (`feeGrowthGlobal`, Algebra `totalFeeGrowth`, Uniswap V4
`getFeeGrowthGlobals`, Orca und Raydium genauso). Der Unterschied über 24 Stunden ist, was eine Position verdient hat, die den
ganzen Tag in der Range war. Dagegen steht die Zahl der Karte (Karte/Buch, 1 = genau).

**Vorher** (1.66.1: Gebühren des Tages durch die Liquidität von diesem Augenblick), 101 Pools auf den Chains mit altem Stand:
76 höchstens ein Viertel daneben. Die Abweichungen hatten vier Gründe:

1. **Die Liquidität am Preis ändert sich über den Tag.** Ein Augenblick sagt wenig, vor allem bei Stablecoins und bei Aero.
2. **Die Gebühren der Quelle:** HyperSwap 0,42 bis 0,45 (WHYPE/UBTC 601 $ statt 1.680 $ am Tag), weil die Quelle dort falsch zählt; jetzt
   Umsatz × Gebührensatz × Anteil der Positionen, beides vom Pool gelesen.
3. **Ruhige Stunden** (Abschlag bei Pools, in denen gerade wenig gehandelt wird) galten auch, wo die Bücher nichts davon zeigen.
4. **Dollarpreise:** 62 von 526 Pools ohne Preis, 11 Token mehr als 5 % daneben (`kurse.ts`); jetzt 7 von 466 und 6 von 846.

**Jetzt** (Bücher der Pools, `src/pool-books.ts`), die neuesten Karten gegen die Bücher der letzten 24 Stunden (`rueckblick.ts`):
Median 1,00, 87 von 90 höchstens ein Viertel daneben.

| DEX, Chain | Median | nahe |
|---|---|---|
| Aero Base / OP / Ink („Ohne Staken“) | 1,00 / 1,02 / 1,01 | 9 von 10 / 9 von 10 / 6 von 6 |
| Uniswap V3 Base / OP / X Layer / Avalanche | 1,00 / 1,01 / 1,00 / 0,97 | Avalanche 6 von 7, sonst alle |
| Uniswap V4 Base / OP / Unichain | 1,00 / 0,99 / 1,00 | Unichain 8 von 8 |
| PancakeSwap, SushiSwap Base; Fluxion Mantle | 1,00; 1,10 | alle |

**Chains ohne alten Stand:** Beim ersten Ansehen bleibt nur der Augenblick, vom nächsten Tag an gilt der gemerkte Zähler
(`BookMemory`). Der erste Blick, nachgerechnet über jeden einzelnen Tausch der letzten 24 Stunden (`rueckblick.ts`, Weg `logs`):

| Chain | Median | nahe | Gebühren des Tages |
|---|---|---|---|
| Ethereum (44 Pools) | 1,00 | 28 | bei Uniswap, PancakeSwap, SushiSwap 1,00 bis 1,02, 30 von 30 nahe |
| Arbitrum (48) | 1,00 | 36 | Uniswap, PancakeSwap, SushiSwap 1,00 bis 1,02, Camelot 1,01 (das Skript zeigt 0,86: Es zieht den Anteil des DEX nicht ab) |
| Polygon (15) | 0,97 | 8 | Uniswap V3 1,00 (9 von 9) |

Die Gebühren stimmen also; was abweicht, ist die Liquidität von jetzt gegen die des Tages. V3-Pools führen auch die mittlere
Liquidität selbst (`observe`), aber nur etwa jeder dritte einen ganzen Tag weit, und der Gewinn war klein (Abstand in der Mitte
×1,30 statt ×1,41, `observe-probe.ts`): nicht gebaut.

**Eine volle Stunde danach** (`buecher.ts`: Karte und Zähler merken, nach 1,02 h wieder lesen; die Karte mit dem Umsatz dieser Stunde statt
des Tages): **239 Pools auf allen Chains, Median 0,99, 182 höchstens ein Viertel daneben.**

| DEX | Median (nahe) |
|---|---|
| Uniswap V3 | Ethereum 1,01 (9 von 9), BNB Chain 1,01 (10/10), Arbitrum 1,00 (10/10), Base 1,00 (10/10), Polygon 0,98 (8/10), OP 0,94 (7/8), Robinhood 0,96 (7/9), Avalanche 0,99 (4/6) |
| Uniswap V4 | Ethereum 0,99 (7/7), Base 0,97 (4/6), Unichain 0,98 (6/8), Robinhood 1,03 (1/2), BNB Chain siehe unten |
| PancakeSwap | Ethereum 1,02 (6/6), BNB Chain 0,99 (17/20), Arbitrum 1,00 (8/9), Base 1,00 (10/10) |
| SushiSwap, Camelot, QuickSwap | 1,01 bis 1,20 (10/10), 0,99 (7/7), 1,05 (2/2) |
| Orca, Meteora, Raydium | 0,93 (9/10), 1,13 (4/9), 0,68 (0/4, siehe unten) |
| Aero | OP 1,02 (5/9), Ethereum 1,05 (4/8), Arbitrum 1,11 (4/5), Base 0,86 (6/10), Robinhood 0,77 (3/10), Ink 1,43 (2/6): Gebührensatz und Liquidität wechseln dort von Stunde zu Stunde |

- Das Fenster muss passen: Nach 0,86 h stand fast überall 0,87, weil DexScreener nur ganze Stunden zählt. Erst nach mindestens 1 h vergleichen.
- **Uniswap V4 auf der BNB Chain, USDT/USDC:** Karte 0,2 %, Zähler 46 bis 504 %. Das sind Ausreißer im Zähler (nächster Absatz), kein Verdienst; die
  App übernimmt solche Werte nicht (`believable`).

**Ausreißer im Zähler:** Bei 3 von 107 Pools (WETH/USDT und USDC/WETH 0,01 % auf PancakeSwap Ethereum, USDC/WETH 0,05 % auf Polygon)
stammen 87 bis 97 % des Zählers aus Tauschen, die den Preis kurz weit wegrissen; eine Position bekommt davon nichts.
`rueckblick.ts` zählt das je Tausch (Anteil innerhalb ±0,5/1,5/3,5/10 %). Die App zieht es über die Ticks ab; live auf den Chains mit
altem Stand haben so fast alle V3- und V4-Pools ihre Grenzen, und die normalen behalten den ganzen Zähler (`grenzen-probe.ts`).
Drei Fassungen waren falsch: nur der nächste Tick (neu belegte zählen von vorn), „was alle sagen“ (der Tick bei ±30.000 sieht
keinen Ausreißer) und Grenzen bei ±5 % (ziehen auch langsame Bewegungen ab, die der Bot mitgeht). Der Beweis an echten Verträgen
steht in `e2e/buecher-pruefung.ts`.

**Rewards** (`gestaked-probe.ts`, `rewards-probe.ts`, `farm-probe.ts`): Pharaoh genau die Rate der Karte (1,00), Ramses 1,00 bis 1,02, CAKE auf der
BNB Chain 0,92 (9 von 10 nahe), Hybra 0,73 bis 0,85 bei kleinen Pools mit wenigen gestakten Positionen. Blackhole über 26 h 0,62 bis
2,71, weil die gefarmte Liquidität wandert. Aero „Gestaked“ rechnet mit der mittleren Liquidität der letzten 24 h.

**Was sagt den nächsten Tag am besten voraus?** (`vorhersage.ts`, `ungestaked-probe.ts`, `farm-vorhersage.ts`; Abstand in der Mitte, bei jedem
zehnten Pool mehr als)

| | Bücher des Vortags | Augenblick |
|---|---|---|
| Aero „Ohne Staken“ | ×1,44, ×2,78 | ×2,02, ×14,8 |
| Uniswap V3 | ×1,42, ×2,3 | ×1,47, ×3,5 |
| Uniswap V4 | ×1,51, ×2,8 | ×1,51, ×4,5 |
| Farmen von Blackhole (110 Fälle) | ×1,48, ×8,20 | **×1,27, ×2,37** → dort bleibt der Augenblick |

**Raydium und Orca:** Der Zähler einer Stunde wich ab (Raydium 0,60), aber es ist kein Rechenfehler: Über 9,2 h (aus alten Positionen gelesen,
`solana-tag.ts`) lag dieselbe Karte bei 1,37. Der Handel schwankt von Stunde zu Stunde, und DexScreener und Raydium zählen weniger Umsatz
als GeckoTerminal (18,2 gegen 22,7 Mio. $ am Tag bei SOL/USDC).

**Algebra (1.66.3):** Die Ausreißer werden auch dort abgezogen, geprüft an echten Verträgen (`npm run e2e:algebra`, Algebra 1.0 und Integral) und
live an 25 Pools (QuickSwap, Camelot, Thena, Blackhole, Supernova: Werte jenseits von ±10 % überall zwischen 0 und dem ganzen Zähler; ohne
Grenzen nur zwei Stablecoin-Pools von Supernova). **Anteil der Positionen an der Gebühr**, aus `globalState` gelesen: Camelot 85 % (fünf
Pools), QuickSwap USDC/USDT0 85 %, MYST/USDC 100 %. KyberSwap nennt die ganzen Gebühren, DefiLlama und GeckoTerminal rechnen mit 85 %:
Die App rechnet beides auf den Anteil des Pools um.

**Orca und Raydium, wessen Umsatz stimmt?** (23.12.2026, je 60 Pools) Orcas eigene Zahl ist im Median genau die von GeckoTerminal,
DexScreener zählt dort 0,84 davon. Raydiums eigene ist die von DexScreener; bei WSOL/USDC sind das 0,77 von GeckoTerminal, bei ANT/USDC
0,86. Über 25 h (alte Positionen, `solana-tag.ts`) lag die Karte bei WSOL/USDC bei 0,68 der Bücher.

Entschieden hat es eine Messung an den Pool-Konten selbst (`solana-umsatz.ts`, 23.12.2026, 60,3 min, jeder Tausch gezählt). Die Quelle
über die letzte Stunde, geteilt durch die Zählung an der Chain:

| Pool | GeckoTerminal | DexScreener |
|---|---|---|
| Orca SOL/USDC, SOL/ZEC, CBBTC/USDC, ZEC/USDC, JUP/USDC, KMNO/SOL | 0,95 bis 1,01 | 0,5 bis 0,85 |
| Orca SOL/WHETH, SOL/WBTC, TRUMP/USDC | 0,87 bis 0,92 | ebenso |
| Orca NVDAX/USDC | 0,48 | 0,14 bis 1,00, schwankt |
| Raydium WSOL/USDC | 0,93 | 0,79 |
| Raydium ANT/USDC, MRVL/USDC | 0,90 und 1,00 | 0,94 beim ersten |

Der Zuwachs des Gebühren-Zählers passt zum gezählten Umsatz (1,00 bis 1,06). GeckoTerminal ist also die richtige Quelle für beide, und
Raydiums eigene Zahl ist zu klein. Was die Zähler jenseits von ±1.000 Ticks buchen, war in 1,3 h nichts (0,0 %): Ausreißer wie auf
den EVM-Chains spielen dort keine Rolle.

**Rewards bei Orca und Raydium** (23.12.2026): Staking gibt es dort nicht. Rewards stecken im Pool selbst und kommen ohne Zutun. Von Orcas 200 größten
Pools zahlt gerade nur SOL/bSOL welche (unter 0,2 % im Jahr), bei Raydium 12 konzentrierte Farmen, alle mit unter 2.500 $ im Pool. In der
APR des Pool-Finders fehlt damit nichts.

Grenzen: Der freie Solana-Knoten gibt keine alten Stände und keine Suche nach Programmkonten heraus. Dort werden Ausreißer nicht
abgezogen; der Zähler gilt bis zum Dreifachen der Gebühren des Tages. Die Zähler von Thena und Supernova rücken nur bei Tauschen vor.

### Noch einmal eine Stunde danach (24.12.2026 vormittags, `buecher.ts`, nach 1,03 h, bis zu 4 Pools je DEX und Chain)

**84 Pools mit Handel, Median Karte/Buch 1,03, 66 höchstens ein Viertel daneben, keine Fehler.** Uniswap V3, PancakeSwap, SushiSwap, HyperSwap, Project X und Ramses
auf Robinhood je DEX und Chain meist 0,9 bis 1,15. Ohne Handel in der Stunde (nicht vergleichbar) waren 19 Pools. KyberSwap, GeckoTerminal, Orca und Raydium waren beim Lesen der Liste nicht
erreichbar: Orca und Raydium fehlen in dieser Runde.

Weit daneben lagen fast nur **Aero-Pools mit wechselnder Gebühr** (bis 6,7-fach). Nachgeprüft:
- **Über 24 Stunden stimmt die Karte** (alte Stände auf Base und Ink, Karte gegen Zähler): WETH/USDC CL50 189 zu 192 %, WETH/DRV 490 zu 490 %, USD₮0/WETH auf Ink 623 zu 632 %, WETH/KBTC 46 zu 48 %,
  zwei Dollar-Paare 0,4 und 0,6 zu 0,4 und 0,7 %. Nur die eine Stunde war ruhiger (WETH/DRV 22 %). Bei zwei weiteren Pools auf Base gab der Knoten keine Antwort.
- **Robinhood Chain:** Der Knoten behält alte Stände nur 10 bis 40 Minuten, ein ganzer Tag ist dort nicht prüfbar. In der Stunde lag bei SPCX/USDG 2,2- bis 2,4-mal so viel Liquidität am Preis wie im
  Tagesmittel, bei 0,028 statt 0,044 % Gebühr: Das erklärt einen Faktor 3,5 von 6,7, bei USDG/GLD 2,5 von 3,9, bei WETH/NVDA alles. Der Rest ist nicht einzeln belegt.
- USDC/WETH 0,05 % auf Uniswap Ethereum (0,25): Die Liquidität am Preis fiel in der Stunde auf ein Fünftel, wer drin war, verdiente mehr.

Die Karte ist also ein Tageswert. Eine einzelne Stunde kann bei diesen Pools um ein Mehrfaches davon abweichen. An der App war nichts zu ändern.

### Über einen ganzen Tag (26. auf 27.12.2026, `buecher.ts`, 24,35 Stunden, 242 gemerkte Pools)

**193 Pools mit Handel, Median Karte/Buch 1,01, 137 höchstens ein Viertel daneben, keine Fehler.** Die Karte vom 26.12. morgens, umgerechnet auf den Umsatz des Tages danach, gegen das, was die Pools in diesen 24 Stunden wirklich je
Liquidität verteilten. Uniswap V3 je Chain 1,00 bis 1,10, V4 0,86 bis 1,14, PancakeSwap 0,99 bis 1,04, SushiSwap, Project X, HyperSwap, Camelot, QuickSwap, Orca und Raydium 0,97 bis 1,07.

Weit daneben, jeder Fall nachgesehen:
- **Aero (Median 1,2 bis 2,2 je Chain): Die Karte stimmte, der Tag danach war ruhiger.** Mit alten Ständen auf Base und Ink nachgerechnet, Karte gegen die 24 Stunden davor: WETH/USDC 204,0 zu 204,5 %, USDC/CRCLC 140,0 zu 139,9 %,
  USDC/cbBTC 194,0 zu 194,4 %, WETH/cbBTC 38,4 zu 38,4 %, USDC/GEN 1.190 zu 1.190 %, BNKR/WETH 789,9 zu 789,6 %, USD₮0/WETH auf Ink 372,0 zu 371,5 %, USDC/WETH 519,9 zu 519,5 %. Die Gebühr wechselt dort mit der Schwankung: Am ruhigen Samstag
  nach Weihnachten fiel sie zusätzlich zum Umsatz, die Umrechnung über den Umsatz allein reicht deshalb nicht.
- **Alandale, WETH/SPY: 27 % Gebühren auf der Karte, 0 im Buch. Das war ein Fehler der App.** Alle Gebühren gehen dort an die Voter (`communityFee` 1000), `algebraFeeShare` las nur die Bauart von QuickSwap und Camelot. Behoben am 27.12.2026: Der Teil der
  Positionen wird jetzt auch bei Algebra Integral (Alandale, Nest, Blackhole, Thena, KittenSwap, Supernova) am Pool gelesen.
- Einzelne Pools mit einem Ausschlag nach oben im Buch (WETH/USDT auf PancakeSwap Ethereum 2.750 statt 80 %, drei USDT/USDC auf Uniswap V4 BSC): Große Tausche bei wenig Liquidität am Preis; das sieht keine Karte vorher.
- SOL/USDC mit Bin-Schritt 1 und PIXEL/SOL auf Meteora: Der Preis verließ die Range in Minuten. Die Karte sagt „solange der Preis darin bleibt“.

Base macht seit Ende 2026 alle 0,2 Sekunden einen Block (nicht mehr alle 2): Wer alte Stände über die Blocknummer sucht, muss das Tempo messen. Ein erster Lauf mit 2 Sekunden zeigte einen 50-mal zu kleinen Zähler und sah nach einem Fehler der App aus.

### Der zweite Blick auf denselben Pool (29.12.2026)

Die Zahlen eines Pools werden zweimal berichtigt: in der Liste mit dem Verzeichnis (`renewed`) und noch einmal, sobald seine Karte gelesen ist (`RangeReader.checked`). Beide gehen durch `checkedPool`, und das rechnete beim zweiten Mal dasselbe noch einmal ab:
- **PONS/WETH auf Ramses (Robinhood): 88,8 % in der Liste, 7,1 % auf der gelesenen Karte**, PONS/USDG 34,4 und 9,2 %. Richtig war die Liste. Die Gebühr, die der Pool selbst nennt (0,08 statt 1 %), wurde zweimal eingerechnet.
- GROW/GULD: 0,93 % in der Liste, 1,78 % auf der Karte. Die Kürzung für ruhige Pools galt beim zweiten Mal nicht mehr.
- 112 von 2.922 Pools nannten eine andere Gebühr als die Chain, 31 winzige standen als „0 %“ da.

Behoben: Der berichtigte Eintrag trägt Gebühr, Anteil (`fee`, `lpShare`) und die Gebühren des ganzen Tages (`dayFeesUsd`). Gegenprobe mit der Liste, wie die App sie baut (6.920 Pools): Bei 2.917 Pools, die in Liste und Verzeichnis stehen, ändert der zweite Blick nichts mehr, und keiner nennt eine andere
Gebühr als seine Chain. **Regel: `checkedPool` zweimal angewandt muss dasselbe ergeben wie einmal** (Tests in `test/pool-check.test.ts` und `test/pool-directory.test.ts`).

### Milliarden, die es nicht gibt (29.12.2026)

Aufgefallen beim Sortieren der Liste nach Geld: Die zwei größten Pools waren keine.
- **USDT/KET auf Blackhole: 1,85 Mrd. $**, darin 1,43 USDT. Die Kursberechnung (`src/prices.ts`) nimmt den Pool mit der größten Tiefe, und die wird aus der Liquidität am Preis gerechnet. Bei einem unsinnigen Preis kostet die nichts:
  44.000 $ Tiefe bei 10.210 $ je KET, der Markt sagt 0,00016 $. Die App fragt dann DexScreener und zeigt es richtig; schweigt DexScreener, galt der falsche Kurs.
- Gemessen an 396 Token auf 9 Chains (Kurs nur aus Pools gegen den Markt): Liegen unter 100 $ des Gegenstücks im Pool, war der Kurs bei 5 von 10 falsch, bis zum 62-Millionenfachen; darüber bei keinem um mehr als ein Viertel.
  **Regel:** Sagt der Markt nichts dazu, zählt ein Pool nur mit 100 $ echtem Geld, sonst der nächste (`hasMoney`). Gegenprobe: 441 von 457 Kursen unverändert. DAI auf Optimism hat ohne den Markt jetzt keinen Kurs: Aero hat dort nur
  einen leeren Pool, und auf Base und Optimism fragt die Wallet bewusst nur Aero und den Markt.
- **QUSD/M1 auf Polygon: 2,85 Mrd. $** aus zwei Token, die niemand kennt, nur von GeckoTerminal gezählt. Der einzige solche unter 6.920 Pools (`outOfThinAir` in `src/pool-sources.ts`).
- Dabei gefunden: Antwortete ein DEX beim ersten Blick auf eine Chain nicht, fehlte er in den Kursen **bis zum nächsten App-Start**. Startete die App ohne Netz, blieb auf den meisten Chains nur Uniswap V4 (`askSilentSources` in `wallet-home.ts`).

### Pools der Fonds- und Aktien-Token (27.12.2026, „die apr immer noch nicht passen“)

- **Umsatz:** jeder Tausch von 24 Stunden auf der Chain gezählt (`notes/pool-suche/umsatz-kette.ts`), Robinhood und Base: DexScreener stimmt bis auf wenige Prozent.
- **Warum die APR nicht passte:** Sie kam für die meisten Pools aus DefiLlama, und das nennt den Vortag; bei Aktien ist der Unterschied zwischen einem Handelstag und einem Feiertag groß. Jetzt zählen Umsatz und Geld im Pool
  der letzten 24 Stunden (Verzeichnis, `src/pool-directory.ts`). Bei Algebra Integral wird der Teil der Positionen am Pool gelesen (oben, Alandale), und ein Pool, dessen Gebühr DefiLlama rundet, steht nicht mehr
  zweimal mit zwei verschiedenen Zahlen in der Liste (`matchLlama`).
- **HyperEVM (45 Karten) und Ink (43):** APR je Range ohne Fehler gelesen. Nests Pools geben alle Gebühren an die Voter; ohne Staken verdient eine Position dort nichts, die Karte zeigt deshalb den Ertrag mit Staken
  (WHYPE/USDC ±3,5 % 298 %).

### Die erste Prüfung (1.66.1, `range-gegen-kette.ts`)

Ein V3-Pool führt selbst mit, wie viel Gebühren je Liquidität anfielen (`feeGrowthGlobal`). Der Unterschied über 24 Stunden ist
genau das, was eine Position von ±3,5 % verdient hat, die den ganzen Tag in der Range war. Dagegen die Zahl der Karte (Gebühren des
Tages durch die Liquidität am Preis von jetzt, 1.000 $ dazu): **Median Karte/Buch 0,98 über 23 Pools** auf Base, OP Mainnet,
Unichain und Avalanche (Uniswap, PancakeSwap, SushiSwap), 19 davon zwischen 0,75 und 1,25. Die größten Abweichungen (0,62 bis
1,92) sind Pools, in denen sich die Liquidität am Preis über den Tag stark ändert.

- Nicht ging es auf Ethereum, BNB Chain, Arbitrum, HyperEVM und der Robinhood Chain: Deren freie Knoten geben den Stand von
  gestern nicht heraus.
- Nicht dabei: Uniswap V4, Algebra-DEXe, Solana und die Zeile „Gestaked“ von Aero.

## Niemand am Kurs (29.12.2026)

Alle 3.523 Pools des Verzeichnisses nach der Liquidität am Kurs gefragt: Bei 26 ist sie gerade null (15 davon Uniswap V4). Die Karte teilte dort die Gebühren des letzten Tages nur durch die eigenen 1.000 $ und zeigte für jede Range dieselbe
erfundene Zahl: ETH/LWT auf Base viermal 25.821 %, ETH/UNRESTRICT 10.678 %, ATOS/USDC auf Ethereum 10.550 %. Der Umsatz kam aber von Liquidität, die inzwischen woanders liegt; ohne sie kommt der nächste Tausch gar nicht erst hierher.
- Jetzt steht dort „gerade keine Liquidität am Kurs, deshalb keine APR“ (`emptyAtPrice` in `src/pools.ts`), in der Tabelle und in den Formularen ein ganzer Satz. Rewards zählen weiter: Die fließen auch, wenn niemand da ist, und wer kommt, bekommt sie alle.
- Hat der Pool Bücher über den letzten Tag (`bookedApr`), gelten die: Sie sagen, was eine Position dort wirklich bekommen hat.
- Bei Meteora hieß derselbe Fall „gerade nicht lesbar“; auch das sagt jetzt den wahren Grund. Die Range-Automatik für Solana wählt dann keine Breite nach solchen Zahlen.
- **Fast niemand ist auch niemand:** In HAVANA/USDT auf BNB Chain liegen 1,3 Mio. $, innerhalb von ±10 % um den Kurs aber 1,12 $; die Karte zeigte viermal 658 %. Bei 2.500 Pools gemessen, welcher Teil des Gelds innerhalb von ±10 % liegt: Unter
  einem Zehntausendstel sind es 36, davon 7 mit Handel; der nächste gehandelte liegt erst bei einem Tausendstel. Dort sitzt die Grenze (`LEAST_AT_PRICE` in `src/gauge-pools.ts`). Kleine Pools (2.000 bis 6.000 $), in denen 1.000 $ fast allein
  wären, behalten ihre hohe Zahl: Die Rechnung stimmt dort, nur der Umsatz hält nicht.
- Bücher gelten bei leerem Kurs nur, wenn sie an den Ticks nachgesehen haben (`near`); sonst gibt es nichts, woran man sie messen könnte.
- Nachprüfen an echten Pools: `notes/apr-pruefung/niemand-am-kurs.ts`.
- **Erkennungszeichen:** dieselbe APR bei ±0,5 % und ±10 %. Das gibt es bei keinem echten Pool außer Fables.

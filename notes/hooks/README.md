# Uniswap-V4-Pools mit Hook: Zählung vom 23.12.2026

Frage des Nutzers vom 23.12.2026: „Es fehlen dann ja noch viele weitere v4 Pools wenn die vorher alle ausgelassen wurden mit hook“. Das
stimmte. Bis 1.66.2 fiel jeder Pool mit Hook aus allen Listen, egal was der Hook darf.

## Die Regel seit 1.66.3

Die Rechte eines Hooks stehen in den niedrigsten 14 Bits seiner Adresse und sind damit für immer fest.

| Rechte | Neue Position | Vorhandene Position |
|---|---|---|
| nur rund ums Tauschen, nimmt nichts (Bits 6, 7, 12, 13) | ja | ja |
| nimmt einen Teil der Tausche (Bits 2, 3), Tausch kostet zusammen höchstens 3 % | ja, Gebühr groß angezeigt | ja |
| nimmt mehr als 3 % | nein | kein Tausch in diesem Pool (anderer Weg oder warten) |
| darf Ein- oder Auszahlungen ablehnen (Bits 8 bis 11) | nein | ja, wie seit 1.11.0 |
| darf dabei Beträge verändern (Bits 0, 1) | nein | nein |

Wer bei Ein- und Auszahlungen nicht gefragt wird, kann das Geld einer Position nicht festhalten. Er kann nur die Tausche verteuern oder
sperren. Den Preis dafür misst die App selbst (`UniswapV4.hookFee`), denn keine Quelle nennt ihn.

## Ergebnis

Gezählt mit `notes/hooks/v4-hooks.ts`: GeckoTerminal, je Chain die ersten fünf Seiten nach Volumen und nach Zahl der Tausche, 1.121 Pools auf neun Chains.

| Art | Pools | ab 10.000 $ |
|---|---|---|
| ohne Hook | 877 | 396 |
| Hook nimmt nur bei Tauschen | 33 | 22 |
| Hook redet nur bei Tauschen mit, nimmt nichts | 40 | 19 |
| Hook darf Ein- oder Auszahlungen ablehnen | 63 | 45 |
| Hook darf dabei Beträge verändern | 33 | |
| Schlüssel am PositionManager unbekannt | 75 | |

Von den „unbekannten“ sind die großen nachgesehen (Ereignis `Initialize` am PoolManager): PONS, CASHCAT und AI gegen USDG auf der Robinhood
Chain haben keinen Hook und 0 % Gebühr, YIELD/WETH und AEON/USDC (Arbitrum) einen Hook, der Beträge verändern darf. Da fehlt der App nichts.

In die App kommen Pools ab 10.000 $, bei denen die Einzahler überhaupt etwas bekommen (`scripts/hook-pools.ts`, `src/hook-pool-data.ts`). Mit allen zehn
Seiten, die GeckoTerminal hergibt (745 V4-Pools ab 10.000 $), waren es am 23.12.2026 **53**: Robinhood Chain 22, Base 14, Ethereum 6, BNB Chain 6, Unichain 2,
Polygon, Arbitrum und Avalanche je 1. Dazu gAIX/USDG und USDC/PAXG aus dem ETF-Katalog.

- **16 der 22 auf der Robinhood Chain gehören Fables.** Deren Hook setzt nur die Gebühr. Man kann dort über Fables einzahlen (Anteile im
  Hook, mit Staken FABLES) oder wie in jeden V4-Pool direkt über Uniswaps PositionManager: Dann gibt es nur Handelsgebühren, aber ohne die 10 %
  Claim-Gebühr von Fables. Beides steht im Pool-Finder, als „Fables“ und als „Uniswap V4“. Geprüft mit `fork:anlegen` (cbBTC/USDG).

- **gAIX/USDG** (Robinhood Chain, KI-Korb von Goldstein): Hook `0x71b971dAbD4c91b3ED84E5e35d6237d5ef8550CC`, 0,3 % an die Einzahler,
  0,7 % an den Hook (am Abend des 23.12.2026 vom Betreiber auf 1 % erhöht, zusammen 1,3 %; nachsehen mit `gebuehr-jetzt.ts`). 232.832 $ im Pool, 14.648 $ Umsatz am Tag: etwa 7 % APR.
- Die Körbe von Reserve auf der BNB Chain (BUILDOUT, POWER, ROBOTS) haben einen Hook, der nichts nimmt.
- **Dynamische Gebühren** (Hook `0x81f9…00C4` auf Base, `0x9e82…40c4` auf Unichain) ändern sich im Lauf des Tages: Bei cbHYPE/USDC waren es binnen einer
  Stunde 0,244 % und 0,215 %. Die App fragt sie nach jedem Laden neu.
- Eine APR aus einem Tag ist hier wie überall eine Momentaufnahme. Surplus/WETH (182 %) war bei der Zählung vier Tage alt.

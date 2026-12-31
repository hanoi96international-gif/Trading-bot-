# Tauschen: alle Wege zur Auswahl, Pools von Uniswap V4 und Hooks (gebaut, Stand 31.12.2026)

Auftrag des Nutzers (30.12.2026): „Bei den swap wird zwar der beste Weg vorverlegt aber es müssen auch die Alternativen ausgewählt werden können / Ich hatte oft Probleme beim swap mit hooks oder v4 Pools“.

## Wie die App jetzt tauscht (2.3.3)

- Alle Wege stehen zur Auswahl, jeder eigene Pool vorher an der Chain geprobt. Aufbau: `notes/entwickler.md`, „Neu in 2.3.3 (Tauschen)“; für den Nutzer: `anleitung/wallet.md`.
- **Gegen echte Uniswap-Verträge geprüft** (`e2e:uniswap-v4`, V10): ein Hook, der nur die Preisabfrage ablehnt, einer, der zumacht, einer, der 1 und dann 8 % nimmt, ein Token mit 5 % Steuer, einer, den niemand verkaufen kann, und ein Pool, der nur Käufe zulässt. Was die Probe sagte, kam auf die letzte Stelle an.
- **Bridge und HyperCore** haben nichts zu wählen: Die Bridge kennt nur Relay, HyperCore nur sein eigenes Orderbuch.
- **Gefunden beim Schreiben der Anleitung,** nicht durch einen Test: Ein Weg, den die App nicht von selbst nimmt, war nicht antippbar, wenn er der einzige war. Und ein Token, der sich nicht wieder verkaufen ließ, stand zwar mit Warnung da, aber vorgewählt.
- **Ganz gegengelesen** (31.12.2026), auch die Teile einer anderen Session. Gefunden und behoben: Beträge in Anlegen und Bridge standen in Dollar, auch wenn jemand Euro eingestellt hat; „Umwandeln“ nannte auf jeder Chain ETH; ein Tipp, während die App noch rechnete, tat nichts und sagte nichts (`SwapChoice.taken`).
- **Noch offen (braucht Netz):** `scripts/rehearsal/v4-tausch.ts` noch einmal gegen die sechs gemessenen und die fehlenden Chains, jetzt mit dem Weg der App (`prepareSwap` statt eigener Rechnung), und wie lange die Proben an echten Knoten dauern.

## Das Tempo eines Angebots (31.12.2026)

Das Handy schickt höchstens **vier Anfragen zugleich** (`NativeBridge.java`); was auf dem Rechner parallel geht, wartet dort. Ein Angebot auf Base brauchte rund 240 Anfragen: im Mittel 5,0 s, mit den neuen DEXen 6,7 s. Deshalb zählt die Zahl der Anfragen, nicht nur ihre Dauer.
- **Kursfragen gehen gebündelt** über Multicall3 (`src/quoters.ts`, `platform.ts`): Was ein Quoter antwortet, hängt vom Pool ab, nicht davon, wer fragt. Ausnahme: V4-Pools mit Hook, die gehen einzeln (ein Hook darf nach dem Absender fragen).
- **Höchstens 10 Kursfragen je Bündel** (`MAX_QUOTES`): An allen Knoten der 14 Chains gemessen, 10 gehen überall; 20 lehnen publicnode auf BNB Chain und Mantles eigener Knoten ab, 50 auch beide Knoten von Avalanche, der von Ethereum, der Robinhood Chain, rpc-gel auf Ink und publicnode auf OP Mainnet (Grenze: 50 Millionen Gas je Aufruf). Sagt ein Knoten trotzdem „zu viel“ (`TOO_MUCH`), teilt die App das Bündel.
- **Die Pools eines Paars** merkt sich die App (`pool-map.ts`), statt sie bei jedem Angebot neu zu suchen.
- **Ergebnis auf Base:** rund 35 statt 240 Anfragen, 1,45 bis 1,5 s statt 5 bis 6,7 s, dieselben Angebote.
- **Noch langsam:** das erste Angebot nach dem Start der App (3 bis 7 s) und HyperEVM (7,3 s, danach 2,2 bis 3,6 s): Dort gehen rund 32 Fragen an Pools mit Hook einzeln.

Messen: 4 Bahnen und 40 ms je Anfrage dazu, sonst sieht der Rechner schneller aus als das Handy. Tests: `quotes-together`, Gegenproben in `gegenproben/`.

## Wie die App bis 2.3.2 tauschte

`Trader.prepareSwap` (`src/app/trader.ts`) fragt gleichzeitig: den **einen** besten Pool über alle DEXe (`bestQuote`: V3-Bauarten und Uniswap V4), KyberSwap und Velora, dazu zwei Schritte über einen Zwischen-Token (nur wo es keinen Vermittler gibt oder sonst nichts gefunden wurde).
Es gewinnt, was nach Gas am meisten bringt. Die Tabelle im Formular zeigt die anderen Wege nur, antippen kann man sie nicht. Gesendet wird: Freigabe, bei V4 Permit2, dann der Tausch; geprüft wird jede Transaktion erst kurz vor ihrem Absenden (`sendAndWait`), also nach der Freigabe.

## Gemessen: das Angebot der App gegen den Tausch, wie sie ihn sendet

`scripts/rehearsal/v4-tausch.ts` lässt den Knoten die ganze Folge ausrechnen (Freigabe, Permit2, Router; `eth_simulateV1`, nichts wird gesendet), für 25 $ hin und wieder zurück. Je Hook ein Pool (der tiefste) und die tiefsten ohne Hook; die Pools stammen aus `scripts/pool-scan/zaehlen.ts`.

| Chain | gleich | bringt weniger als gesagt | Angebot da, Tausch scheitert | kein Angebot, Tausch ginge | beides nicht |
|---|---|---|---|---|---|
| Ethereum | 78 | 0 | 3 | 33 | 10 |
| BNB Chain | 40 | 3 (0,06 %, 0,5 %, 1 %) | 2 | 17 | 3 |
| Base | 37 | 0 | 3 | 35 | 18 |
| Unichain | 38 | 0 | 0 | 7 | 0 |
| Ink | 27 | 2 (unter 0,03 %) | 0 | 9 | 1 |
| OP Mainnet | 16 | 0 | 0 | 23 | 0 |

„Kein Angebot, Tausch ginge“ ist zum Teil ein Fehler der Messung: Sie verkauft genau das, was der Kauf brächte, ohne vorher zu kaufen („NotEnoughLiquidity“). Der Rest ist echt. Arbitrum lief zweimal in die Zeitgrenze, Robinhood, Polygon, X Layer, Avalanche und Mantle fehlen noch.

**Woran es wirklich liegt:**
1. **Die App lehnt ab, was ein Hook über 3 % kostet** (`MAX_HOOK_SWAP_COST_PIPS`): „Der Hook des Pools nimmt gerade zu viel“. Häufig sind 4, 5 und 10 % (Token von Startplattformen). Für die Bots ist das richtig. Wer von Hand tauscht, bekommt so gar keinen Weg, auch nicht, um einen solchen Token wieder loszuwerden.
2. **Manche Hooks lehnen den Quoter ab, aber nicht den Router** (Fehler `0x77efb076`; Rechte `00111111000000`; je einer oder mehrere auf Ethereum, BNB Chain und Base): Die App sieht keinen Weg, der echte Tausch ginge durch.
3. **Token mit Steuer beim Überweisen** scheitern in V4 mit `CurrencyNotSettled`: Beim PoolManager kommt weniger an, als der Tausch schuldet. Lösung: erst einzahlen (`SETTLE`), dann mit dem tauschen, was ankam (`amountIn` 0 = ganzes Guthaben, `OPEN_DELTA`).
4. **Manche Hooks nehmen beim echten Tausch mehr, als der Quoter sagt** (BNB Chain: 0,5 und 1 %): Der Tausch fällt unter die Mindestmenge und scheitert, nachdem die Freigabe schon bezahlt ist.
5. **Fallen:** Auf Base ließ sich aus 9 von 33 geprüften Pools mit Hook das Gekaufte nicht wieder verkaufen (Fehler `0x1cf2b6fd`), Token mit Namen wie „USDT TRC20“, „MONERO“, „UNITED GOLD RESERVE“; 5 weitere blieben ohne Antwort. Vor einem Kauf den Rückweg mitrechnen und warnen.
6. Token, die Permit2 ohnehin alles erlauben, lehnen eine neue Freigabe ab (`0x3f68539a`). Die App fragt vorher nach der Erlaubnis und ist davon nicht betroffen (im Code nachgesehen, noch nicht an der Chain).

## Was die Knoten ausrechnen können (`scripts/rehearsal/knoten.ts`)

- `eth_simulateV1` (mehrere Transaktionen hintereinander): Base, Ethereum, Robinhood, Arbitrum, Optimism, Ink, BNB Chain, Polygon, Unichain, Mantle. **Nicht:** Avalanche, X Layer, HyperEVM, Arc.
- **Code an der Adresse der Wallet für einen einzelnen `eth_call`** (Überschreiben des Zustands): **alle 14 Chains.** Deshalb die Generalprobe darauf bauen; `eth_simulateV1` nur als Gegenprobe, wo ein Token oder Hook Verträge als Käufer ablehnt.

## Der Plan, wie er war (Punkte 1 bis 5 und 7 gebaut, 6 nachgesehen)

1. **`src/rehearsal.ts`** mit `scripts/rehearsal/Rehearsal.sol` (geschrieben, übersetzt mit solc 0.7.6, noch nicht benutzt): Die Wallet bekommt für einen Aufruf diesen Code. `compare(ways)` rechnet mehrere Wege aus, jeden vom Stand von jetzt; `run(steps)` macht die Schritte eines Weges und
   gibt das Ergebnis als Fehlerdaten zurück, das macht alles ungeschehen. `isValidSignature` sagt zu jeder Unterschrift ja (Permit2 fragt Wallets mit Code danach). Schritte je Weg: Guthaben, Freigabe (`soft`), Permit2, Tausch, Guthaben; auf Wunsch der Rückweg.
2. **`prepareSwap` teilen:** alle Wege sammeln (die besten drei bis fünf Pools statt einem, zwei Schritte, KyberSwap, Velora), jeder mit fester Kennung; `planOf(weg)` macht daraus den Plan. Jeder Weg wird geprobt, bevor er zur Wahl steht: Was wirklich ankommt, steht in der Zeile, was scheitert, mit seinem Grund.
3. **Formular:** Die Zeilen der Tabelle sind antippbar, „bester Weg“ bleibt vorgewählt und gekennzeichnet; Unterschied zum besten in $ und %, Gas, Gebühr des Hooks. Über 3 % Kosten: Weg wählbar, aber mit auffälliger Warnung und nie vorgewählt. Die Wahl bleibt über neue Angebote bestehen (`swapDraft`). Die Bestätigung nennt den gewählten Weg
   und was er weniger bringt.
4. **Scheitert ein Weg,** bietet die App den nächsten mit einem Tippen an und sagt, dass nichts getauscht wurde.
5. **Bots** nehmen weiter den besten Weg, ihre Grenzen (3 %, Kurswirkung) bleiben.
6. Dasselbe für „Mit einem anderen Token bezahlen“ (`zap.ts`), Solana, HyperCore und Bridge nachsehen: Wo es mehrere Wege gibt, müssen sie wählbar sein.
7. Tests mit Gegenprobe, Abschnitt im App-Test, `e2e:uniswap-v4` um einen Hook erweitern, der den Quoter ablehnt, und um einen Token mit Steuer.

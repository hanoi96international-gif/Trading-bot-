# Tauschen: alle Wege zur Auswahl, Pools von Uniswap V4 und Hooks (gebaut, Stand 31.12.2026)

Auftrag des Nutzers (30.12.2026): „Bei den swap wird zwar der beste Weg vorverlegt aber es müssen auch die Alternativen ausgewählt werden können / Ich hatte oft Probleme beim swap mit hooks oder v4 Pools“.

## Wie die App jetzt tauscht (2.3.3)

- Alle Wege stehen zur Auswahl, jeder eigene Pool vorher an der Chain geprobt. Aufbau: `notes/entwickler.md`, „Neu in 2.3.3 (Tauschen)“; für den Nutzer: `anleitung/wallet.md`.
- **Gegen echte Uniswap-Verträge geprüft** (`e2e:uniswap-v4`, V10): ein Hook, der nur die Preisabfrage ablehnt, einer, der zumacht, einer, der 1 und dann 8 % nimmt, ein Token mit 5 % Steuer, einer, den niemand verkaufen kann, und ein Pool, der nur Käufe zulässt. Was die Probe sagte, kam auf die letzte Stelle an.
- **Bridge und HyperCore** haben nichts zu wählen: Die Bridge kennt nur Relay, HyperCore nur sein eigenes Orderbuch.
- **Gefunden beim Schreiben der Anleitung,** nicht durch einen Test: Ein Weg, den die App nicht von selbst nimmt, war nicht antippbar, wenn er der einzige war. Und ein Token, der sich nicht wieder verkaufen ließ, stand zwar mit Warnung da, aber vorgewählt.
- **Ganz gegengelesen** (31.12.2026), auch die Teile einer anderen Session. Gefunden und behoben: Beträge in Anlegen und Bridge standen in Dollar, auch wenn jemand Euro eingestellt hat; „Umwandeln“ nannte auf jeder Chain ETH; ein Tipp, während die App noch rechnete, tat nichts und sagte nichts (`SwapChoice.taken`).
- **An allen 14 Chains mit dem Weg der App geprobt:** nächster Abschnitt.

## Die Tausche der App an den echten Chains (31.12.2026)

`scripts/rehearsal/wege-probe.ts <chain> [hooks] [ohne] [andere]` nimmt aus einem Lauf des Verzeichnisses (mit `DETAILS=1`) die Pools mit dem meisten Handel, kauft jeden Token für rund 25 $ und verkauft ihn wieder, als Wallet, die ihn wirklich hält, alles mit `Trader.prepareSwap`, wie jemand von Hand es sieht. Nichts wird gesendet. Gezählt wird wie am Handy (vier Anfragen zugleich, je 40 ms dazu).
Wo der Knoten `eth_simulateV1` kann, rechnet ein zweiter Zeuge V4-Wege ohne die Probe der App nach. Ein Angebot über 4 Sekunden sagt, worauf es gewartet hat.

| Chain | Tausche | Angebot | kein Weg | kein Halter gefunden | Mitte | Anfragen (höchstens) |
|---|---|---|---|---|---|---|
| Ethereum | 34 | 34 | 0 | 0 | 1,2 s | 17 (52) |
| BNB Chain | 24 | 23 | 0 | 1 | 0,9 s | 13 (28) |
| Base | 34 | 31 | 2 | 1 | 1,3 s | 17 (35) |
| Arbitrum | 24 | 21 | 1 | 2 | 0,9 s | 13 (30) |
| OP Mainnet | 18 | 18 | 0 | 0 | 1,5 s | 12 (28) |
| Polygon | 20 | 20 | 0 | 0 | 1,0 s | 13 (29) |
| Avalanche | 20 | 18 | 0 | 2 | 1,2 s | 15 (35) |
| Unichain | 12 | 12 | 0 | 0 | 0,7 s | 11 (24) |
| Ink | 34 | 33 | 0 | 1 | 2,7 s | 31 (57) |
| Robinhood Chain | 34 | 28 | 0 | 6 | 3,0 s | 47 (73) |
| X Layer | 20 | 15 | 2 | 3 | 3,2 s | 19 (33) |
| HyperEVM | 8 | 8 | 0 | 0 | 3,6 s | 31 (51) |
| Arc | 30 | 23 | 0 | 7 | 1,7 s | 26 (56) |
| Mantle | 8 | 8 | 0 | 0 | 3,6 s | 16 (27) |

**Noch einmal am 01.01.2027, auf dem Stand des Releases** (mit Velora; vier Chains zugleich, deshalb etwas langsamer):

| Chain | Tausche | Angebot | kein Weg | kein Halter gefunden | Mitte | Anfragen (höchstens) |
|---|---|---|---|---|---|---|
| Ethereum | 34 | 34 | 0 | 0 | 0,9 s | 16 (45) |
| BNB Chain | 24 | 23 | 0 | 1 | 1,3 s | 13 (28) |
| Base | 34 | 33 | 0 | 1 | 1,3 s | 16 (32) |
| Arbitrum | 26 | 21 | 3 | 2 | 1,2 s | 15 (30) |
| OP Mainnet | 18 | 18 | 0 | 0 | 1,6 s | 14 (33) |
| Polygon | 20 | 20 | 0 | 0 | 0,9 s | 12 (29) |
| Avalanche | 18 | 16 | 0 | 2 | 0,9 s | 15 (32) |
| Unichain | 12 | 12 | 0 | 0 | 0,6 s | 11 (24) |
| Ink | 34 | 24 | 1 | 9 | 3,5 s | 37 (55) |
| Robinhood Chain | 34 | 28 | 0 | 6 | 2,0 s | 48 (75) |
| X Layer | 34 | 14 | 10 | 10 | 3,7 s | 21 (48) |
| HyperEVM | 8 | 8 | 0 | 0 | 3,2 s | 31 (51) |
| Arc | 28 | 23 | 0 | 5 | 1,7 s | 24 (49) |
| Mantle | 8 | 8 | 0 | 0 | 3,5 s | 16 (27) |

- **Der zweite Zeuge** kam 45-mal von 45 auf dieselbe Menge.
- **Die 14 ohne Weg, jeder nachgesehen:** sechs lehnt der Hook ab (v4MSTR, v4CRCL, v4COIN und v4HOOD auf X Layer, AEON auf Arbitrum beim Kauf und beim Verkauf; beim Verkauf stand nur „Kein Weg gefunden“, jetzt steht der Grund dabei). Bei sieben konnte der Kursdienst gerade nicht gefragt werden (X Layer, FORA auf Arbitrum): GeckoTerminal nimmt 30 Fragen je Minute, und die Probe fragt für jeden Token; die App sagt genau das und rät, es in einer Minute noch einmal zu versuchen. **Einer war ein Fehler der App:** SIPHON auf Ink ließ sich kaufen (ETH → HKT → SIPHON), der Verkauf hieß „Kein Weg gefunden“.
- **Der Fehler:** Liegt der Pool mit dem teuren Hook im ersten der zwei Schritte, ließ die App ihn auch von Hand weg (`twoSteps` in `trader.ts` fragte den ersten Schritt wie für einen Bot). Beim Kauf ist er der zweite Schritt, da galt er. Jetzt gilt er in beiden. Dabei aufgefallen: Ein Weg über zwei Schritte mit so einem Hook war vorgewählt und trug die Warnung nicht; jetzt muss man ihn selbst wählen.

Aus dem ersten Lauf (31.12.2026):
- **Der zweite Zeuge** kam überall auf dieselbe Menge (0,000 %), außer bei RUBBO auf Ink, dessen Kurs sich sekündlich verschiebt.
- **Die fünf ohne Weg** sind richtig: Aus dem Pool von QUADRA auf Base war um 16:52 Uhr UTC alles Geld abgezogen worden (die Ticks sind leer, DexScreener nannte eine halbe Stunde später noch 91.000 $); v4MSTR und v4CRCL auf X Layer und FORA auf Arbitrum liegen in Pools, deren Hook jeden fremden Router ablehnt. Die App nennt jetzt diesen Grund statt „Kein Weg gefunden“.
- **Langsame Angebote** (6 bis 8,6 s, je Chain eins oder zwei) lagen an der Probe selbst: So viele Angebote hintereinander bremst KyberSwap („zu viele Anfragen“), dann wartet die App 3 Sekunden (`Turns`). Eine einzelne Person kommt da nicht hin.

**Was die Probe fand, und was jetzt gilt:**
1. **Fallen, bei denen der Verkauf durchgeht,** aber 99,9 % weg sind: RUBBO (`0x17b829f1…`, 1,9 Mio. $ „Handel“ am Tag) und `0x761a30ca…` auf Ink, `0x717c65f9…` auf der Robinhood Chain, `0xb2000…eadf23` auf Base. Die App schrieb nur „kostet zusammen etwa 100 %“ und nahm so einen Weg von selbst. Jetzt gilt als Falle, was weniger als die Hälfte zurückbringt (`isTrap`, `LEAST_BACK` in `trader.ts`): nie von selbst, in der Liste „beim Verkauf wären 99 % weg“, vor der Wahl die Warnung.
2. **Köder:** Für 25 $ kamen nach den Kursen 107 $ oder 1.537 $ heraus. Ab dem 1,2-fachen (`TOO_GOOD`) sagt die App, dass ein Kurs nicht stimmt oder der Token ein Köder ist.
3. **V4-Pools, deren Schlüssel niemand nennt** (X Layer: 75 von 186 mit Handel): `v4-keys.ts`, siehe `notes/pool-suche/README.md`.
4. **Schweigt der Kursdienst,** der die Pools eines Token nennt, hieß das „Kein Weg gefunden“. Jetzt sagt die App, dass sie es gerade nicht weiß (`MarketPrices.silentAbout`); Bots zählen es nicht als Fehlschlag.
5. **Zwei Schritte über einen Token dazwischen:** Lehnte der Hook des zweiten Pools den Quoter ab, fiel der Weg wortlos weg. Von Hand wird er jetzt an der Chain geprobt (`TwoStep.silent`): Er geht, oder der Grund steht da.
6. **Chains mit einem einzigen Knoten** (Robinhood Chain, Arc): Der der Robinhood Chain nimmt rund 25 Anfragen je Sekunde und antwortet nach 0,4 s wieder. Kam eine Anfrage, während er gerade „zu viele“ gesagt hatte, gab es nur einen Versuch. Jetzt einen zweiten nach einer Sekunde (`postRaw` in `platform.ts`).
7. **Arbitrum, Polygon, OP Mainnet:** DexScreener kennt dort keinen V4-Pool (0 von je 30, überall sonst alle). 37 Pools mit 6,9 Mio. $ und 17 Token, die nur dort handeln, blieben unbekannt. Tausch und Suche fragen dort auch GeckoTerminal (`V4_UNLISTED` in `pool-sources.ts`), der Tausch höchstens 2,5 s.

## Das Tempo eines Angebots (31.12.2026)

Das Handy schickt höchstens **vier Anfragen zugleich an einen Host** (`Lanes.java`; bis 2.3.3 vier an alle zusammen); was auf dem Rechner parallel geht, wartet dort. Ein Angebot auf Base brauchte rund 240 Anfragen: im Mittel 5,0 s, mit den neuen DEXen 6,7 s. Deshalb zählt die Zahl der Anfragen, nicht nur ihre Dauer.
- **Kursfragen gehen gebündelt** über Multicall3 (`src/quoters.ts`, `platform.ts`): Was ein Quoter antwortet, hängt vom Pool ab, nicht davon, wer fragt. Ausnahme: V4-Pools mit Hook, die gehen einzeln (ein Hook darf nach dem Absender fragen).
- **Höchstens 10 Kursfragen je Bündel** (`MAX_QUOTES`): An allen Knoten der 14 Chains gemessen, 10 gehen überall; 20 lehnen publicnode auf BNB Chain und Mantles eigener Knoten ab, 50 auch beide Knoten von Avalanche, der von Ethereum, der Robinhood Chain, rpc-gel auf Ink und publicnode auf OP Mainnet (Grenze: 50 Millionen Gas je Aufruf). Sagt ein Knoten trotzdem „zu viel“ (`TOO_MUCH`), teilt die App das Bündel.
- **Die Pools eines Paars** merkt sich die App (`pool-map.ts`), statt sie bei jedem Angebot neu zu suchen.
- **Ergebnis auf Base:** rund 35 statt 240 Anfragen, 1,45 bis 1,5 s statt 5 bis 6,7 s, dieselben Angebote.
- Langsam blieben das erste Angebot nach dem Start der App und HyperEVM; seit 2.4.0:

| erstes Angebot nach dem Start | bis 2.3.4 | ab 2.4.0 | jedes weitere |
|---|---|---|---|
| Base | 1,1 bis 1,7 s | 0,4 bis 0,5 s | 0,5 → 0,4 s |
| Ethereum | 1,2 bis 4,8 s | 0,5 s | 0,5 s |
| Arbitrum | 1,7 bis 2,0 s | 0,7 bis 1,3 s | 0,7 s |
| Robinhood Chain | 2,5 bis 3,2 s | 1,3 s | 1,2 s |
| HyperEVM | 5,9 bis 7,5 s | 2,8 bis 4,3 s | 1,8 → 1,6 s |

Gemessen am 01.01.2027 mit `scripts/rehearsal/erstes-angebot.ts` (Gas-Münze gegen Dollar, 25 $; `TRACE=1` zeigt jede Anfrage). Zwei Dinge machten es aus:
- **`Trader.readAhead`:** Stehen beide Token im Formular, liest die App die Pools des Paars, die Zwischen-Token und die Kurse, während der Nutzer den Betrag tippt (gemessen mit 2 Sekunden). Nichts hängt davon ab; was scheitert, fragt das Angebot selbst.
- **Guthaben und Gaspreis laufen neben den Kursfragen,** nicht davor (zwei Runden zum Knoten). Fehlt Guthaben, steht das trotzdem zuerst da.
HyperEVM bleibt langsamer: Jede Runde zu seinen Knoten dauert 210 bis 350 ms, und ein Angebot braucht fünf.
- **Dabei gefunden:** HyperEVMs Knoten findet manchmal seinen eigenen neuesten Block nicht („invalid block height“, 2 von 24 Angeboten), und das Angebot brach mit „could not coalesce error“ ab. Jetzt fragt die App den nächsten Knoten (`troubleOf`), und ohne ihn gilt der Gaspreis (`latestBaseFee`).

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

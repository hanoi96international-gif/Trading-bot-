# Tempo von „Finden“ (01.01.2027, für 2.3.4)

Meldung des Nutzers: „Wenn ich von empfohlen auf apr 24hr Wechsel oder so macht er das nicht oder dauert ewig / Pools mit apr laden dauert auch ewig“.

## Messen

`npx tsx scripts/rehearsal/finden.ts <Gruppe> 4` öffnet die gebaute Web-App mit echten Daten: Prozessor auf ein Viertel gebremst, 40 ms je Anfrage dazu, Bahnen wie am Handy (`LANES=je`: 4 je Host, 24 insgesamt; `LANES=alle`: 4 für alle zusammen, wie bis 2.3.3). Gezählt werden nur Karten mit fertiger APR, nicht die mit „liest …“.
- `PROFILE=<datei>` schreibt ein Profil des Prozessors, `TRACE=<datei>` jede Anfrage und die Zahl der Aufrufe je Vertragsfunktion. Dafür lesbar bauen (`READABLE=1 npm run build:web`) und **danach wieder ohne** bauen.
- Vorher `NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost` setzen.

## Ergebnis (Gruppe Stables, 25 Karten)

| | 2.3.3 | 2.3.4 |
|---|---|---|
| andere Reihenfolge gewählt | nichts, bis man woanders hintippt | nach 0,1 s |
| APR je Range gleich nach dem Start der App | erste Karte nach 19,5 s, 23 von 25 nach 35 s | 14 nach 5,8 s, 24 von 25 nach 10 s |
| APR je Range nach „APR (24 h)“ | nach 25 s noch keine | 21 von 25 nach 2,9 s |
| Prozessor ohne Arbeit | 1,3 von 39,5 s | 7,6 von 26,5 s |

Alle und Krypto ähnlich (17 bis 20 von 25 nach 3 s). Abgewiesene Anfragen der Chains: einzelne, nicht mehr als vorher.

## Woran es lag

1. **Ein Auswahlfeld behält nach der Wahl den Fokus**, und die Seite wird nicht neu gezeichnet, solange ein Feld den Fokus hat. Kein Test sah es, weil Playwright ohne Fokus wählt; der App-Test nimmt jetzt den Fokus wie ein Finger.
2. **Vier Anfragen zugleich für alle** (`NativeBridge.java`) und vier Pools zugleich (`range-reader.ts`). „Mehr Bahnen“ allein brachte aber nichts, denn:
3. **Der Prozessor war der Engpass:** rund 27.000 einfache Fragen an Verträge in 30 Sekunden, die ethers je siebenmal zwischen Text und Bytes umwandelte. Erst das Profil zeigte es, die Zahl der Anfragen allein nicht.
4. **Aeros Pools warteten auf alle 1.500 Pools aller Chains**, der letzten Chain wegen. Jetzt kommen die sichtbaren zuerst, jede Chain einzeln, und bis dahin stehen die letzten Zahlen da.
5. **Die Liste wurde für jede Quelle neu zusammengestellt**, zwölfmal je 0,3 s.
6. **Beim Speichern der Liste stand die Seite still** (`keepBest`, 1,5 s gebremst am Stück, einmal je Durchgang): jetzt in kleinen Schritten (`breathe`).

## Ab 2.4.0: das Verzeichnis beim Start

Der Emulator rechnet etwa vierzigmal langsamer als ein Rechner und zeigt dadurch, was sonst untergeht: Beim Start las die App ihr Verzeichnis (1,9 MB, rund 11.000 Pools) in einem einzigen Stück ein, 35 von 158 Sekunden. Am Rechner 0,24 s, am Handy also etwa eine Sekunde, in der kein Tippen ankommt.
Jetzt in Portionen (`inPieces`, `mapInPieces` in `breathe.ts`): dieselbe Zeit, längstes Stück 34 statt 241 ms. Übernommen wird erst das fertige Verzeichnis. Messen: `npx tsx scripts/rehearsal/verzeichnis-zeit.ts <pools.json>`.
**Feste kleine Portionen verhungern:** Mit 8 ms je Portion stellte sich das Verzeichnis nach jeder wieder hinten an, hinter die Antworten aller Knoten. Auf einem Vierzehntel des Prozessors war es erst nach 44 Sekunden da, und bis dahin las die App die APR für Karten, die gleich wieder verschwanden (letzte APR nach 51 statt 28 s in 2.3.4). Jetzt darf eine Portion so lange dauern, wie sie warten musste, höchstens 50 ms (`breathe`): Verzeichnis nach 6 Sekunden.
Aufgefallen ist es nur, weil die Liste auf dem virtuellen Handy beim Update kürzer war als beim Mal davor. Nach jeder Änderung am Tempo auch mit `finden.ts Alle 14` messen und gegen die veröffentlichte Fassung (`git archive <commit> docs`, als `dist/pwa`), nicht nur mit 4.
**Falle beim Messen im Emulator:** Fragen über die Entwickler-Schnittstelle stehen hinter der Arbeit der Seite an und warten bis zu 90 Sekunden, auch wenn kein Stück lang ist. Das sieht aus wie ein Hänger; 2.3.3 und 2.3.4 verhalten sich gleich. Erst das Profil sagt es (`Profiler` über dieselbe Schnittstelle, Namen über eine Quellkarte desselben Baus).

## Was noch Zeit braucht

- Kurse: Für jeden Token sucht `PriceOracle` alle Pools gegen alle Dollar über alle DEXe (rund 9.000 `getPool`). Idee, nicht gebaut: den Kurs aus dem Pool selbst nehmen, wenn er tief genug ist.

Gegenproben: `S=<ordner> bash notes/tempo/gegenproben/alle.sh` (59 Änderungen, jede bemerkt ein Test).

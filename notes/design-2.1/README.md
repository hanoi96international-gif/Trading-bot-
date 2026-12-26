# Das neue Design (2.1.0): Entwurf und was gilt

Auftrag vom 25.12.2026: „Welches Design findest du besser?“, dann „Ja bitte / Mach es so optimal wie möglich“ zu Bildern alt neben neu, darauf **„Mach direkt das Release ich vertraue dir“**: gebaut als **2.1.0**. Die Skripte hier zeichnen
nur den Entwurf; die App selbst: `src/app/ui.ts`, `position-card.ts`, `home-tokens.ts`, `bots-ui.ts`, `web/style.css` (Regeln in CLAUDE.md, „Gestaltung“).

Beim Bauen anders als im Entwurf: Unter der Token-Zeile steht die Chain, die Menge unter dem Wert (wie bisher). „Ohne echtes Geld“ statt „Nur auf Papier“ (dort stehen auch Bots, die nur melden). „Finden“ behält die Zeile mit den
Kategorien; Auswahl, DEX, Zeitraum und Mindest-TVL liegen hinter dem Filter-Knopf. Vaults und Fonds sind genauso Zeilen zum Aufklappen wie die Pools. Der Modus eines Bots lässt sich auf seiner Seite umstellen.

- **Fünf Reiter:** Übersicht, Positionen, Finden (Pools, Vaults, ETFs und Aktien, DEXe), Swap (mit Bridge), Bots. Verlauf über die Uhr oben, Optionen über das Zahnrad.
- **Übersicht:** Guthaben, vier Knöpfe, Warnungen, dann sofort die Positionen mit Balken (wo der Preis in der Range steht). Token von EVM und Solana in einer Liste.
- **Bots:** eine Zeile je Bot, getrennt nach „Mit echtem Geld“ und „Nur auf Papier“; ein Lern-Trader unter Level Trader gehört zum Papier, auch wenn er auf „Automatisch“ steht. Alles Weitere auf der Seite des Bots.
- **Farben:** Blau für alles, was man antippt, Grün und Rot nur für Gewinn und Verlust, Gelb nur für Warnungen. Kosten, Limits und Warnungen bleiben immer sichtbar.
- **Preis dafür:** Verlauf, Optionen und der Schalter „Bot im Hintergrund“ (hinter „Bot läuft“) brauchen einen Tipp mehr.

**Nachgebessert mit 2.1.1** (Nutzer, 26.12.2026: „Die Darstellung der Pools muss optimiert werden / Ich will die echten apr je Range sehen / So muss ich es erst über mehr öffnen“, „Finde beim Design nach der Umstellung auf 2.1 weiter
Verbesserungen“, „Die DEX soll auf individuell ausgewählt werden nicht nur blockchain“):
- **Was eine Entscheidung trägt, gehört auf die zugeklappte Zeile.** Beim Umbau war die APR je Range hinter „Mehr“ gerutscht, vorn stand groß der Pool-Schnitt, den niemand bekommt. Jetzt stehen die vier Ranges vorn, der Schnitt klein daneben.
- Chain und DEX als zwei Felder über der Liste, nicht im Filter. Die Range-Tasten beim Anlegen nennen ihre APR.
- Tauschen auf Solana und HyperCore sieht aus wie auf den EVM-Chains. Lange Erklärungen der DEX-Karten sind eingeklappt, Abzeichen sind grau (Blau nur zum Antippen).
- Auf 344 und 360 Punkten wird nichts mit „…“ abgeschnitten, was eine Zahl, eine Chain oder ein DEX ist: Zwei lange Auswahlfelder stehen untereinander (`finderPick`), Namen brechen nur an den Punkten um (`.in-parts`), was keinen Platz hat, fällt als
  Ganzes weg (`.whole-parts`).
- Ein Balken nur, wo er etwas aufteilt: Kommt alles aus Gebühren, steht das in Worten da (`aprSplit`). Schildchen, die nichts sagen („Andere/Andere“, „Ø 30 T –“), sind weg.
- Ein Pool sieht überall gleich aus: im Pool-Finder, unter „Pools nach APR“ und im Kasten „Pools mit Ertrag“ einer Fonds-Karte (dort war die APR je Range in ein Raster geraten, das Paar und Zahl aus dem Bild schob).
- Eine Seite zeichnet sich nur neu, wenn sich auf ihr etwas ändert: `update()` statt `update(true)` für alles, was im Hintergrund fertig wird und auf dieser Seite nicht steht.

Alle Zahlen sind Beispiele. Gemessen mit den Seiten des App-Tests auf 412 Punkten: Übersicht jetzt 3.694 Punkte lang, neu 1.640; Bots (15 Stück) jetzt 19.730, neu 1.083.

```bash
npx esbuild src/app/logo-data.ts --format=esm --outfile=<teile>/logos.mjs
sed -n '/^const PATHS/,/^}/p' src/app/icons.ts | sed 's/^const/export const/; s/} as const;/};/' > <teile>/icons.mjs
node notes/design-2.1/entwurf.mjs <teile> <bilder>                 # neu-*.png (ganze Seite), erster-*.png (erster Bildschirm)
node notes/design-2.1/vergleich.mjs <SCREENSHOTS des App-Tests> <bilder>   # vergleich-*.png
```

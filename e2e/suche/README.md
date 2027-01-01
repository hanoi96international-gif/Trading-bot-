# Fehlersuche neben den geschriebenen Tests

Die App des App-Tests bleibt am Ende offen, mit allen Positionen, Bots und Einträgen, und arbeitet Aufträge ab, die in einem Ordner auftauchen. So wurden 2.0.1 und
2.1.0 geprüft.

```bash
npm run build:web && mkdir -p e2e/suche/laeuft
JOBS=$PWD/e2e/suche/laeuft SCREENSHOTS=/tmp/bilder E2E_PORT=8900 npm run test:app     # nach etwa 12 min: „BEREIT“
cp e2e/suche/auftraege/normal.job.ts e2e/suche/laeuft/                                # Ergebnis: e2e/suche/laeuft/normal.txt
```

| Auftrag | Was er sucht |
| --- | --- |
| `normal` | Zufallsklicker: tippt, füllt Felder, scrollt; meldet Seitenfehler, „undefined“, „NaN“, Bildfehler |
| `schmal` | dasselbe auf 344 Punkten |
| `stoerung` | (muss am Ende sagen, wie viele Antworten gestört waren; Schalter nur über `ctx.chaos`, nie per Import) dasselbe, ein Drittel aller Antworten spät, leer, abgeschnitten, durchlöchert oder abgelehnt; danach darf nichts offen bleiben |
| `speicher` | jeder gespeicherte Eintrag auf neun Arten beschädigt: Die App muss starten, der Tresor unverändert bleiben (`TEIL=1/2` und `2/2` auf zwei Kopien) |
| `kreis` | Seiten, die sich im Kreis neu zeichnen: Die Uhr geht vor (2 min, 25 min, 3 h), einmal mit Netz, einmal ohne, einmal mit lauter Ablehnungen (knapp 1 h). Zählt die Zeichnungen und misst die Rechenzeit: Eine Seite, die niemand anfasst, hat Ruhe. Geteilt mit `TEIL=1/2`, einzelne Durchgänge mit `MODI=ohne Netz,Bot an` |
| `leck` | Speicher, Elemente und Lauscher über Hunderte Reiterwechsel, Fenster und Durchläufe |
| `update` | die alte Fassung (`ALT=<ordner>/dist/web`) arbeitet auf den Daten, dann startet die neue darauf: Tresor, Einstellungen, Bots, Verlauf, jede Seite. Ohne den Java-Teil |
| `spur` | wo der Code über Antworten mit Lücken stolpert: jeder Fehler der Maschine mit seinem Weg durch den Code, und welche davon beim Nutzer als „die Antwort war unvollständig“ ankommen. Braucht eine eigens gebaute Seite (`SPUR=<app.js>`, steht oben im Auftrag); bremst die Seite, also nicht neben Messungen |
| `profil` | womit die ersten Sekunden vergehen, normal und wenn alle Verträge fehlen |

Eine leere Datei `ende` im Ordner beendet das Warten: Der App-Test läuft dann normal zu Ende (Tempo, schmale Ansichten). So reicht ein Lauf für Suche und strengen Test.

**Am Ende jedes Laufs steht, wie viele Klicks ankamen** (rund 200 in einer Minute, über 90 %). Bis zum 30.12.2026 traf der Klicker bei offenem Fenster immer die Seite dahinter: 46 Schritte in einer Minute, einer davon angekommen, „0 Funde“. Aufgefallen ist es nur
an den Schrittzahlen, die in zwei Läufen genau gleich waren. Seine Läufe mit der Fassung im Repo (seit 2.1.1) sagen deshalb über Fenster und Formulare nichts aus; was bei 2.0.1 und 2.1.0 lief, liegt nicht mehr vor. Kommt weniger als die Hälfte an, ist das jetzt selbst ein Fund. `WEG=1` schreibt jeden Schritt mit.

`SEED=…` gibt andere Zufallsläufe. Ein neuer Stand in `dist/web` gilt ab dem nächsten Auftrag, die Kopie muss dafür nicht neu starten. Mit einem alten `dist/web` und danach dem neuen auf denselben Daten wird daraus
eine Update-Probe. Nicht neben Messungen der Geschwindigkeit laufen lassen.

**Ein Lauf, viele Funde (seit 2.1.0):** Beim großen Umbau eine Kopie des App-Tests nehmen, in der `assert` und `until` nur melden statt abzubrechen (`assert` in einen `Proxy` packen, der den Fehler mit der
Zeilennummer druckt). Ein Lauf zeigt dann alle Stellen, die nicht mehr passen. Danach zählt nur der strenge Lauf.

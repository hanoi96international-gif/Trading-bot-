# Was du selbst erledigen musst: Schritt für Schritt (Stand 23.12.2026, zu 1.66.1)

Diese Punkte kann nur der Nutzer erledigen. Knopf-Namen an der App geprüft, die Schritte bei Relay und Google an deren
Anleitungen. Technische Punkte stehen in `offene-punkte.md`.

## A. Zuerst

### 1. Relay-Schlüssel für die Bridge: erledigt (22.12.2026, die Bridge läuft damit)

Er bleibt bei jedem Update gespeichert: nichts löschen, nichts neu eintragen. Nur falls die App einmal sagt, dass Relay ihn
nicht kennt, oder für ein zweites Gerät:

1. `https://dashboard.relay.link` öffnen und anmelden → **Apps** → deine App.
2. Unter **API keys** auf das **Kopier-Symbol** neben dem Schlüssel tippen. Nicht abtippen: Angezeigt wird er gekürzt, und
   `app_id_…` und `key_id_…` sind nur Kennungen. Beschränkungen für IP und Webseite leer lassen.
3. Conan Money: Optionen → „Bridge (Relay)“ → einfügen → **Speichern**. Ab 1.66.0 fragt die App sofort Relay und sagt, ob er
   stimmt.

### 2. Update und Sicherung

1. Übersicht: Steht oben „Update verfügbar“ (1.66.1), **Jetzt aktualisieren** und im Android-Fenster **Aktualisieren** tippen.
2. Nachsehen, ob der Gewinn/Verlust noch oben im Reiter Positionen und auf jeder Karte steht.
3. Optionen → „Sicherung“ → Passwort zweimal eingeben (mindestens 8 Zeichen) → **Datei speichern**.
4. Die Datei zusätzlich an einen zweiten Ort legen (PC oder Cloud), nicht nur aufs Handy.
5. Passwort und Seed-Phrase (oder privaten Schlüssel) getrennt davon aufschreiben: Der Schlüssel ist nicht in der Sicherung.

### 3. Läuft der Rebalance sauber durch?

1. Übersicht → die Uhr oben rechts (Verlauf) → „Protokoll“.
2. Den letzten Rebalance suchen, vor allem den der Position auf Arbitrum. Gut ist „Rebalance fertig. Neue Position #…“.
3. Steht dort ein Fehler oder hängt er: Foto vom Protokoll und von der Karte der Position schicken.

## B. Einmal einrichten (kostenlos)

### 4. Tagesbericht und Wächter

1. `https://healthchecks.io` öffnen, kostenloses Konto mit E-Mail anlegen.
2. Einen Check anlegen: Period 30 Minuten, Grace Time 30 Minuten.
3. Die Ping-Adresse kopieren (`https://hc-ping.com/…`). Unter „Integrations“ nachsehen, dass deine E-Mail eingetragen ist.
4. Conan Money: Optionen → „Tagesbericht und Wächter“ → Uhrzeit wählen → Adresse bei „Wächter“ einfügen → **Speichern und
   Wächter testen**. Es muss „Der Wächter hat geantwortet“ erscheinen.
5. Am Abend prüfen, ob der Tagesbericht kommt (nur bei eingeschaltetem Bot).

### 5. Alte Freigaben entziehen

1. Optionen → „Freigaben“.
2. Steht bei einer Webseite, die du nicht mehr benutzt, „Unbegrenzt“: **Entziehen** (kostet etwas Gas).

## C. In den nächsten Tagen ansehen (kostet nichts)

### 6. Lohnt sich jede Position?

1. Auf jeder Karte unter „Mehr“: „Verdient“ und „Gegen nur halten“ ansehen (zählt seit 1.64.0).
2. Steht „Gegen nur halten“ über Wochen im Minus, lohnt sie sich nicht: breitere Range oder „Auflösen“.

### 7. Range automatisch

1. Karte der Position → „Mehr“ → „Einstellungen“ → Range „automatisch: die Breite mit der besten Netto-APR“.
2. Nach dem zweiten Rebalance im Protokoll „Range automatisch: ±…“ suchen. Wirkt die Breite falsch: Foto.

### 8. Tabelle fürs Finanzamt

1. Verlauf → „Alle Transaktionen als Tabelle“ → **Als Tabelle speichern**.
2. Öffnen und prüfen, ob Datum, Menge und Gebühr stimmen.

### 9. Merkl

Steht auf der Übersicht „Rewards bei Merkl“: **Abholen** und prüfen, ob es im Wallet ankommt.

### 9a. Neu in 1.66.1

1. Reiter **Finden** → Pools, nach APR sortiert, die ersten antippen. Auf manchen steht nach ein paar Sekunden
   „Nachgeprüft: …“ oder „Fast leer“. „Zum Pool“ antippen: Passt der Betrag im Pool ungefähr?
2. Einen Pool mit „Fast leer“ auf Meteora suchen und **Im Bot anlegen** tippen: Früher kam „Meteora antwortet gerade nicht.“, jetzt
   öffnet sich das Formular mit einer Warnung. Dort nichts einzahlen, nur schauen, und **Abbrechen**.

### 9b. Neu in 1.66.0

1. Reiter Finden → **ETFs, Aktien** → Gruppe **Aktien**: Suchen, sortieren, eine Karte öffnen. Stimmen Name und Kurs grob?
2. Weiter unten die Karte „Auf Hyperliquid“: Aktien, Rohstoffe, Währungen und Firmen vor dem Börsengang.
3. Portfolio-Trader: Bot antippen, unter **Risiko** „Ruhig“ oder „Normal“ antippen → **Wechseln**. Geht jederzeit, auch
   zurück. Mit echtem Geld kostet jeder Wechsel Tauschgebühren, denn er kauft oder verkauft dann nach.

## D. Nur, wenn du es benutzen willst (mit etwa 20 $ anfangen)

### 10. Ein Bot

1. Reiter Bots → **Neuer Bot** → Vorlage wählen (am einfachsten Sparplan oder Gas-Wächter).
2. „Höchstens je Aktion ($)“ und „Höchstens am Tag ($)“ klein halten → **Anlegen**. Er startet im Testmodus und sendet nichts.
3. Nach 2 bis 3 Tagen in seinem Verlauf lesen, was er getan hätte.
4. **Bearbeiten** → „Vorher fragen“. Beim nächsten Vorschlag **Ausführen**, dann das Wallet prüfen.
5. Passt alles: „Automatisch“. Im Notfall stoppt der Schalter oben im Reiter (**Not-Aus**) alle Bots.

### 11. Ein neuer DEX, eine neue Chain, Solana

1. Reiter Finden → Pool antippen → **Im Bot anlegen**, kleiner Betrag.
2. Auf der Karte unter „Mehr“ **Jetzt neu aufstellen** und im Protokoll auf „Rebalance fertig“ warten.
3. **Auflösen** und prüfen, ob das Geld zurück im Wallet ist.
4. Bei einem Fehler: Foto vom Protokoll. Am wichtigsten sind Ink (früher „execution error“) und sehr enge Ranges (±0,5 %).

### 12. HLP-Vault

Swap → Bridge → Karte „USDC im HLP-Vault von Hyperliquid“. Nach jeder Einzahlung ist das Geld 4 Tage gesperrt, und
Verluste sind möglich.

### 13. iPhone oder iPad

1. In Safari `https://hanoi96international-gif.github.io/Trading-bot-/` öffnen.
2. Teilen → „Zum Home-Bildschirm“ → Hinzufügen. Ab dann nur über das neue Symbol öffnen.
3. Passwort für den Tresor festlegen, Face ID oder Touch ID einrichten, Wallet eintragen.
4. Jede Position auf einem der beiden Geräte auf „Nur beobachten“ stellen, sonst handeln zwei Bots.

## E. Google-Registrierung: jetzt nichts tun

Ab 2027 will Android weltweit nur noch Apps registrierter Entwickler ohne Umweg installieren; für Deutschland gibt es noch
keinen Termin. Das **kostenlose** Konto („Limited distribution“) geht für diese App nicht: Es nimmt nur Paketnamen, die es auf
Android noch nie gab. Ob eine Registrierung die heutige Play-Protect-Warnung beendet, sagt Google nicht.

**Empfohlen, kostenlos, sobald Google einen Termin nennt** (einmalig, dauert 24 Stunden):
1. Entwickleroptionen des Handys einschalten (Einstellungen → Telefoninfo → siebenmal auf „Build-Nummer“).
2. Dort Apps von nicht verifizierten Entwicklern erlauben und bestätigen, dass dich niemand dazu drängt.
3. Handy neu starten und entsperren.
4. Nach 24 Stunden mit Fingerabdruck oder PIN bestätigen und „unbegrenzt“ wählen (sonst scheitern spätere Updates).
5. Die Entwickleroptionen können danach wieder aus. Der Schalter gilt für alle fremden Apps, also nur Conan Money installieren.

**Oder registrieren** (einmal 25 $, Ausweis und Adressnachweis):
1. `https://android.google.com/developerconsole` → Google-Konto mit Bestätigung in zwei Schritten → „Full distribution“, „Personal“.
2. Zahlen, Name und Adresse, E-Mail und Telefon bestätigen, Ausweis hochladen, auf die Bestätigung warten.
3. „Package names“ → **Register package name** → `de.aerobot.rebalancer`, Name „Conan Money“ → Next.
4. **Select key** → den Fingerabdruck wählen, der mit `62:B4:08:A0` beginnt → **Add key**.
5. **Upload APK** → den Textschnipsel kopieren und Claude schicken (er ist nicht geheim), dazu wie immer die zwei
   Schlüsseldateien. Claude baut die Nachweis-APK (`assets/adi-registration.properties`), du lädst sie dort hoch.

## F. Kurze Antworten und Fotos

| Frage | Vorschlag |
|---|---|
| Fables-Daten für die Web-App kommen 3- bis 6-mal am Tag statt alle 15 min | so lassen |
| Kamino auf Solana einbauen (5,9 statt 4,3 % auf Dollar, eigene Anbindung nötig)? | nein |

Fotos: graue Token-Logos, jeder Fehler, den du siehst, und die Wallet-App, an der sich Conan Money orientieren soll. Nie ein
Foto von Seed-Phrase oder privatem Schlüssel schicken.

Ein Schlüssel von CoinGecko ist nicht mehr nötig: Neue Token trägt Claude seit dem 22.12.2026 ohne ihn nach.

## Quellen

- Relay: <https://docs.relay.link/references/api/api-keys>, <https://docs.relay.link/references/api/api_guides/migrating-to-quote-v3>
- Google: <https://support.google.com/android-developer-console/answer/17131204> (kostenloses Konto),
  <https://support.google.com/android-developer-console/answer/16640821> (Paketname),
  <https://developer.android.com/developer-verification/guides/faq> (Termine, Installieren ohne Registrierung)
- Wächter: <https://healthchecks.io/docs/configuring_checks/>, <https://healthchecks.io/pricing>

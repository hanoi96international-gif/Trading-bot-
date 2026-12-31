# iPhone und iPad (Web-App)

[Zurück zur Übersicht](../README.md)

Apple erlaubt Apps außerhalb des App Stores nur mit Entwicklerkonto. Deshalb gibt es Conan Money für iPhone und iPad
als **Web-App**: dieselbe Oberfläche und derselbe Bot wie in der Android-App, geladen von GitHub Pages und auf dem
Home-Bildschirm wie eine App.

## Installieren

1. Auf dem iPhone in **Safari** öffnen:
   **[hanoi96international-gif.github.io/Trading-bot-](https://hanoi96international-gif.github.io/Trading-bot-/)**.
2. Unten auf **„Teilen“** (Quadrat mit Pfeil) tippen, dann **„Zum Home-Bildschirm“** und „Hinzufügen“.
3. Conan Money ab jetzt **nur über das neue Symbol** öffnen. Nur dort bleiben die Daten dauerhaft gespeichert
   (Safari löscht die Daten normaler Webseiten nach einigen Wochen ohne Besuch), und nur dort sind
   Benachrichtigungen möglich.

Voraussetzung ist iOS bzw. iPadOS 16.4 oder neuer; Face ID zum Entsperren braucht iOS 18.

## Tresor: Passwort und Face ID / Touch ID

Beim ersten Start legst du ein **Passwort für den Tresor** fest (mindestens 8 Zeichen). Damit verschlüsselt die
App den privaten Schlüssel bzw. die Seed-Phrase (AES-256-GCM, das Passwort mit PBKDF2 und 600.000 Runden). Danach
kannst du **Face ID / Touch ID** einrichten: Die App legt dafür einen Passkey an, der den Tresor ebenfalls öffnet.
Ab iOS/iPadOS 18 liefert der Passkey selbst den Schlüssel (PRF). Ältere Geräte (z. B. ein iPad mit Touch ID ohne
iPadOS 18) können das nicht; dort legt die App ab 1.24.2 einen **Geräte-Schlüssel** an, den Safari speichert und
nicht herausgibt, und benutzt ihn erst nach Touch ID / Face ID. Das ist etwas schwächer als mit PRF, das Passwort
bleibt der zweite Weg. Wer beim ersten Start „Später“ gewählt hat, bekommt das Angebot nach dem Entsperren mit dem
Passwort noch einmal („Nicht mehr fragen“ beendet es). Es gibt keinen Server, der das Passwort kennt. **Vergisst du
es (und Face ID / Touch ID geht nicht mehr), ist der Schlüssel auf diesem Gerät weg**: „Passwort vergessen?“ löscht dann den Tresor, und du trägst die Wallet neu ein. Halte deshalb den
privaten Schlüssel bzw. die Seed-Phrase wie gewohnt selbst bereit.

Face ID / Touch ID bzw. das Passwort braucht die App beim Öffnen, nach der eingestellten Zeit (Optionen → Sicherheit, Standard
1 Minute) und vor Überweisungen, Tauschen, neuen Positionen und „Wallet entfernen“.

## Was anders ist als auf Android

- **Kein Hintergrund:** iOS hält Web-Apps an, sobald sie nicht im Vordergrund sind. Der Bot prüft deine
  Positionen deshalb nur, **solange die App offen ist**, beim Zurückkehren sofort. Unter Optionen → „Bot und
  Benachrichtigungen“ hält **„Bildschirm anlassen“** das Display an, solange die App vorne ist. Wer rund um die
  Uhr rebalancen will: ein altes iPhone oder iPad am Ladegerät mit offener App, ein Android-Handy mit der
  Android-App oder der Bot auf einem Rechner.
- **Während eines Rebalance (ab 1.28.1):** Ein Rebalance braucht mehrere Transaktionen nacheinander (meist 1–2
  Minuten). Verlässt du die App mittendrin, hält iOS sie an, und die Position bleibt halb umgebaut „in Arbeit“, bis
  du die App wieder öffnest. Deshalb jetzt:
  - Der Bildschirm bleibt an, solange ein Rebalance oder Compound läuft, auch ohne „Bildschirm anlassen“.
  - Auf der Übersicht steht „… läuft: App bitte offen lassen“, an der Position derselbe Hinweis.
  - Gehst du trotzdem aus der App, kommt eine Benachrichtigung „Nicht fertig: App öffnen“ (wenn du
    Benachrichtigungen erlaubt hast); sie verschwindet, sobald die App wieder vorne ist.
  - Nach einer Pause steht im Protokoll „Die App lief von … bis … nicht“ mit dem Schritt, an dem es stand. So
    unterscheidest du eine Pause durch iOS von einer hängenden Transaktion.
- **Kein Browser mit Wallet, dafür WalletConnect (ab 1.25.0):** aero.xyz und die anderen DEX-Seiten öffnen sich in
  Safari, ohne die Wallet der App. Anmelden geht dort über **WalletConnect** (siehe [Mit Seiten verbinden](positionen.md) oben):
  Link auf der Seite kopieren, in der App einfügen, jede Transaktion in der App bestätigen. Positionen legst du
  außerdem in der App über den Pool-Finder an („Im Bot anlegen“).
- **Läuft nur einmal:** Ist die App schon in einem anderen Tab oder Fenster offen, zeigt die zweite „Schon
  geöffnet“; zwei Bots für dieselben Positionen gibt es so nicht. Ab 1.24.2 fragt die neue Kopie die alte zuerst:
  Antwortet sie nicht (eine angehaltene App im Hintergrund, ein altes Fenster nach einem Update), übernimmt die neue
  sofort. Läuft die andere wirklich, übernimmt **„Hier öffnen“** die App; die andere hält dann an.
- **Updates:** Die Web-App sucht wie die Android-App nach einer neuen Version (Datei `docs/version.json` dieses
  Repositorys): ab 1.23.0 von selbst beim Start, beim Zurückkehren in die App (höchstens alle 5 Minuten) und
  während sie offen ist (bis 1.22.0 nur über Optionen → „Nach Updates suchen“). Sie zeigt „Update verfügbar“; „Jetzt aktualisieren“ lädt sie neu. Anders als bei der APK prüft
  hier keine Signatur, was GitHub Pages ausliefert. Schütze deshalb dein GitHub-Konto mit Zwei-Faktor-Anmeldung:
  Wer in dieses Repository schreiben kann, kann die Web-App ändern.
- **Reiter-Leiste (ab 1.35.0):** Auf dem iPhone stand die Leiste unten nach dem Tippen in ein Feld manchmal mitten
  im Bild und war links abgeschnitten („ersicht“). Ursache: iOS zoomt bei Feldern mit Schrift unter 16 px hinein
  und lässt Leisten nach dem Schließen der Tastatur oft an der alten Stelle stehen. Jetzt haben die Felder auf iOS
  16 px, die Web-App zoomt beim Tippen nicht mehr, die Leiste verschwindet, solange die Tastatur offen ist, und
  rückt an die Unterkante zurück, falls iOS sie woanders lässt. Oben hält ein Streifen in der Farbe der App Text
  von der Uhr und der Statusleiste fern.
- **Reiter-Leiste (ab 1.36.1):** Auch mit 1.35.0 hing die Leiste nach dem Tippen noch mitten im Bild, und beim
  Scrollen wanderte sie mit der Seite aus dem Bild (der Streifen hinter der Uhr ebenso): iOS ließ sie an der Stelle
  des Dokuments hängen. Jetzt scrollt in der Web-App nur noch der Inhalt, das Dokument selbst nie; Leiste und
  Streifen haben so nichts mehr, dem sie folgen könnten. Schiebt iOS das Dokument für ein Feld über der Tastatur
  hoch, setzt die App es zurück, sobald kein Feld mehr gewählt ist.
- Dienste, die keine Anfragen aus dem Browser zulassen, fehlen in der Web-App; das Tauschen nimmt dann die direkten
  Pools.
- **Positionen (ab 2.3.3 immer auf dem Stand der Wallet):** Beim Öffnen, beim Zurückkommen, beim Ziehen zum Neuladen und
  jede Minute vergleicht die App ihre Positionen mit den Chains: Neue kommen im Modus „Nur beobachten“ dazu, geschlossene
  verschwinden (siehe „Zwei Geräte, ein Stand“ in [Positionen](positionen.md)). Bis 2.3.2 zeigte die Web-App nach dem Öffnen oft noch
  Positionen, die es nicht mehr gab: iOS startet sie jedes Mal neu, und die Zählung der Prüfungen begann dabei von vorn. Die Positionen der Solana-Wallet sucht die App ab 1.25.0 über Jupiter (der Solana-Knoten der
  Web-App liefert die Token-Konten nicht); sonst fügst du sie über ihre Adresse hinzu.

Einstellungen, Bots, Verlauf, Protokoll und der Gewinn seit Beginn liegen nur auf dem Gerät (IndexedDB von Safari). Eine Wallet, die schon in
der Android-App läuft, kannst du zusätzlich auf dem iPhone eintragen: Die Positionen und Guthaben zeigen beide gleich. Lass aber nicht beide Bots
dieselben Positionen verwalten: Stelle sie auf einem der beiden auf „Nur beobachten“.

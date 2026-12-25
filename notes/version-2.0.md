# Version 2.0: richtige App, richtige Wallet (Plan, begonnen 24.12.2026)

Auftrag des Nutzers (24.12.2026): „Mach es zu einer richtigen App nicht nur eine kleine Web App / Richtige wallet / Gegen das was das hier kann kann MetaMask einpacken“.

## Vergleich mit MetaMask Mobile (Stand Dezember 2026)

Quellen: Wissen über MetaMask Mobile und eine Suche am 24.12.2026 (Coin Bureau, CryptoSlate, Bankless, Crypto Briefing, Chainwire). Nicht jede Einzelheit ist an MetaMask selbst nachgesehen.

| Funktion | MetaMask | Conan Money 1.70.2 | für 2.0 |
|---|---|---|---|
| Neue Wallet anlegen, Seed-Phrase sichern und prüfen | ja | nein, nur einrichten mit vorhandenem Schlüssel | **bauen** |
| Schlüssel und Phrase wieder anzeigen (Fingerabdruck) | ja | nein | **bauen** (Phrase nur bei hier angelegten Wallets) |
| Mehrere Konten, umbenennen, einzeln importieren | ja | ein Konto | **bauen**: Bot-Konto bleibt, weitere Konten für Wallet-Funktionen |
| Adressbuch, zuletzt benutzte Empfänger, ENS-Namen | ja | nein | **bauen** |
| QR-Scanner (Adresse, Zahlungslink, WalletConnect) | ja | nein, nur eigenen QR zeigen | **bauen** |
| Eigene Token hinzufügen, Token ausblenden | ja | Token aus Liste und Tausch | **bauen** |
| Seite je Token mit Kurs und Verlauf | ja | nein | **bauen** |
| NFTs | ja | nur Positions-NFTs | **bauen** (einfach: anzeigen, senden) |
| Eigene Netzwerke | ja | feste Liste mit eigener RPC-URL | später prüfen |
| Browser für jede Seite, verbundene Seiten verwalten | ja | nur DEX-Seiten; andere über WalletConnect | **bauen**: jede Seite nach ausdrücklicher Freigabe |
| Vorschau, was eine Transaktion bewegt, Warnung vor Betrug | ja | Text der bekannten Aufrufe, Warnung bei Freigaben | **bauen** (Simulation) |
| Beschleunigen und Abbrechen | ja | nur automatisch bei eigenen Vorgängen | **bauen** |
| Meldung bei Geldeingang | ja | nein | **bauen** |
| Links öffnen (`ethereum:`, `wc:`, `solana:`), App-Kurzbefehle | ja | nein | **bauen** |
| Tauschen, Bridge, Staken | ja | ja (KyberSwap, Velora, Relay, Jupiter, Raydium) | bleibt |
| Perps über Hyperliquid | ja (bis 50×) | als Bot | bleibt |
| Wiederkehrender Kauf | ja (seit Dezember 2026) | Sparplan, Korb-Sparplan | bleibt |
| Bitcoin, Tron | ja | nein | nicht geplant |
| Karte, Wettmärkte, Social Trading, Snaps, Hardware-Wallet | ja | nein | nicht geplant |
| Liquiditätspositionen verwalten, Rebalance, Compound, Pool-Finder mit APR je Range, Vaults, Steuer-Übersicht, Wächter | nein | ja | Vorsprung, bleibt |

## Aufbau

- **Bot-Konto bleibt, wie es ist.** Alle Bots, Positionen und Vorgänge hängen an ihm (`Engine`). Weitere Konten sind reine Wallet-Konten: `WalletHome` und `tx.ts` brauchen nur Adresse,
  `signerOn` und `sendLock`. Kein Bot fasst sie je an.
- **Tresor** (`vault-secret.ts`): zusätzlich zu EVM- und Solana-Schlüssel eine Zeile `konten:` (JSON). Ältere Tresore lesen sich gleich.
- **Links und QR** gehen durch eine Stelle (`payment-link.ts`): Sie füllt nur Formulare aus, gesendet wird nie von selbst. Andere Aufrufe als `transfer` in `ethereum:`-Links werden abgelehnt.
- **Sicherheit:** Ein Link oder QR darf nie eine Seed-Phrase verlangen oder annehmen; sieht der Inhalt danach aus, warnt die App.

## Stand (24.12.2026)

**Nicht veröffentlichen, bevor der Nutzer die Test-App am Handy ausprobiert hat.** Er schrieb: „Bevor 2.0 als vollständige android app veröffentlich wird muss wirklich alles ohne irgendwelche Probleme
sicher funktionieren“.

- [x] Links und QR (`payment-link.ts`), Scanner
- [x] Konten im Tresor, Wallet anlegen und sichern
- [x] Adressbuch, zuletzt benutzt, ENS und Basenames, Warnung vor Doppelgängern
- [x] Token-Seite, eigene Token, ausblenden
- [x] Eigener Wallet-Browser („Kannst du einen eigenen Browser nur für die wallet bauen? Diese ist sicher und verschlüsselt und wäre ein Alleinstellungsmerkmal“, „Wenn man bei dexes die entsprechenden
  DEX öffnet muss der eigene Browser zum Einsatz kommen“)
- [x] Vorschau vor dem Senden, Verkaufsaufträge erklärt
- [x] Beschleunigen, Abbrechen, Eingang melden
- [x] App-Gefühl: Übergänge, Vibration, Blätter wegziehen, Ziehen zum Aktualisieren, Kurzbefehle, Teilen, Links
- [ ] Prüfung am Handy mit „Conan Test“
- [ ] NFTs, eigene Netzwerke, Beträge in Euro: nicht in 2.0

**Nur am Gerät prüfbar:** alles in `BrowserPane.java` (Betrugssperre, Löschen beim Schließen, Leisten, Tastatur), Kamera-Erlaubnis, Kurzbefehle, Links aus anderen Apps, Vibration, Zwischenablage.

## Kritisch gelesen (24.12.2026)

Gefunden und behoben, alles vor der ersten Test-App: Verkaufs- und Tauschaufträge ohne Warnung, „Beschleunigen“ vertraute dem Knoten, gesperrte Seiten konnten noch fragen, Adresszeile sprang zu früh um,
Endlosschleife bei Seiten ohne https, Zertifikatsfehler nach einer Weiterleitung blieb stumm, Seiten konnten den Kanal des Seed-Schutzes mitlesen, „Ja“ ließ sich sofort antippen (jetzt 0,7 s gesperrt),
ein Token ohne Antwort galt als leer (Gesamtwert, falscher Geldeingang), erster Geldeingang einer neuen Wallet blieb unbemerkt, neue Pools fehlten im Kurs bis zum Neustart.
Beim App-Test aufgefallen und behoben: Käufe aus der Token-Liste, eigenes Geld aus einer Bridge und ein einmaliges „kein Token“ eines Knotens wurden als Geldeingang gemeldet; nach „Wallet entfernen“
lief die Suche der alten Wallet weiter und verhinderte die der neuen (seitdem startet die Seite dort neu).

## Am virtuellen Handy geprüft (24.12.2026)

Siehe `notes/virtuelles-handy/README.md`: Browser, Unterschrift, Tresor und Update von 1.70.2 laufen auf Android 16. Fünf Fehler nur dort gefunden und behoben. Dazu die Gewinnanzeige nach einem Neustart
(steckte schon in 1.70.2) und Geldeingänge, die neben eigenen Transaktionen untergingen (`WalletHome.received`, `IncomingWatch.gaps`).

## Alle Befunde behoben (25.12.2026)

Auf Wunsch des Nutzers auch alles, was vorher als harmlos oder erklärt galt: Summe ohne Kurs („–“ mit Grund statt 0,00 $), Warnung vor „Konto entfernen“ auch ohne Dollarwert, Gas ohne Kurs in der Übersicht und im
Kassenbuch, letzter Wert nach einem Neustart, „+0,00 $“, Kosten unter einem Cent, Fehlercodes in Worten, geleerte Position, Neuzeichnen im Leerlauf (gemessen: vorher 276 in 3 Minuten bei einem Durchlauf alle 2 s).

Beim Nachsehen auf die Frage „Ist jetzt alles fertig?“ (25.12.2026) kamen dazu: Ziehen zum Neuladen und Wegziehen von Fenstern gingen verloren, wenn die Seite dabei neu gezeichnet wurde (das Zeichen blieb hängen); Gas beendeter
Positionen bekam nie einen Kurs; Beträge unter einem Cent stehen mit ihren Stellen da („0,002 $“). Die Update-Probe von 1.70.2 lief danach noch einmal.

**Mit Absicht so gelassen:** Der Seed-Schutz greift ab sechs Wörtern. Weniger würde in normalen englischen Sätzen anschlagen; fünf von zwölf Wörtern nützen einem Dieb nichts.

## Zweite Prüfung (25.12.2026, „Alles sehr detailliert prüfen und analysieren / Keine Fehler dürfen sein“)

Alles gelesen, was Schlüssel und Geld anfasst: Konten, Tresor (Android und Web), Senden, Bridge, Solana, Wallet-Browser samt Java, Sperre, Updater, WalletConnect, Sicherung. Gefunden und behoben:
- **Beträge:** Die Überweisung las „1.000“ als 1, die Anzeige daneben als 1000. Jetzt liest `typedAmount` (`numbers.ts`) überall gleich und fragt bei Mehrdeutigem nach.
- **Tresor:** `KeyVault.save` löschte den Keystore-Schlüssel nach dem ersten gescheiterten Verschlüsseln. Wäre danach auch das Schreiben gescheitert, wäre die Wallet weg gewesen. Er weicht jetzt nur, wenn er den
  Tresor auch nicht mehr lesen kann.
- **Sperre:** Wer die App verließ, während die Fingerabdruck-Frage offen war, kam später ohne Sperre hinein. Eine offene Frage des Browsers stand über dem Sperrbildschirm.
- **Fragen von Seiten:** Ein Token konnte über seinen Namen eigene Zeilen in die Frage schreiben („X⏎Du bekommst: 5 ETH“); ohne Antwort des Tokens standen erfundene Mengen da; `approve` einer Position an einen
  fremden Vertrag hieß „zum Staken“; eine Freigabe konnte sich als „Login“ ausgeben; Zahlen über 1.000 waren auf sechs Stellen gerundet.
- **Solana:** Senden ohne Adressbuch und Doppelgänger-Warnung, keine Warnung bei Verlust ohne Gegenwert. Bridge an fremde Empfänger ebenso.
- **Seed-Schutz:** Felder in verschlossenen Komponenten (closed shadow root) sah er nicht.
- **iPhone:** Die Web-App läuft in WebKit (WebKitGTK 2.52, die Technik hinter Safari) fehlerfrei durch: Tresor, neue Wallet, alle Reiter, QR-Code, Neuladen, falsches und richtiges Passwort. Safaris „Load failed“ steht
  nicht mehr im Protokoll.

## Vollständige Fehleranalyse (25.12.2026, „Es dürfen gar keine Fehler mehr vorhanden sein“)

- **Kurse:** Schwieg beim stündlichen Nachsehen ein DEX, machte ein kleiner Nebenpool den Kurs (erst seit 2.0). Ohne Marktdienst zählte auch ein fast leerer Pool: unter 500 $ hinter dem Preis gilt er nicht mehr
  (64 Token der Robinhood Chain verglichen; falsch lagen nur zwei mit 73 und 0 $).
- **„Keine Antwort“ hieß „gibt es nicht“:** bei „Kein Weg gefunden“, „kein Pool“, „kein Gas“ und beim Guthaben der Bots. Pools werden bei einem überlasteten Knoten jetzt noch einmal gefragt.
- **Links:** Zahlungslinks für Solana füllten kein Formular. Startete ein Link die App, war er verloren, solange das Guthaben noch gelesen wurde. War der Wallet-Browser offen, lag das Formular unsichtbar darunter.
- **Sperre auf vollständigem Android 14 geprüft** (mit PIN-Frage des Systems): Start, Verlassen während der Frage, Bestätigen, Frage einer Seite hinter der Sperre. Die Regeln stehen in `LockClock.java` mit Java-Tests.
- **Statische Prüfung** mit eslint (typbewusst, außerhalb des Repos) über alle 205 Dateien: keine vergessene Fehlerbehandlung.

## Letzter Durchgang vor dem Release (25.12.2026, „Es muss alles schnell und komplett flüssig und fehlerfrei laufen“)

- **Tempo:** Gemessen mit allen Bots und Positionen, Prozessor auf ein Sechstel. Ein Reiterwechsel baute alle Karten auf einmal, auch zwanzig unter dem Bildschirm: Bots 490 ms, Positionen 397, Pools 357. Seit
  `stages.ts` kommt zuerst, was man sieht: 89, 128, 207 (Endstand; 1.70.2 brauchte 301, 260, 397). Scrollen durchgehend 60 Bilder je Sekunde. Der App-Test misst das ab jetzt mit. Ein Geldeingang baute den Pool-Finder neu auf, obwohl er kein Guthaben zeigt.
- **Wallet-Browser:** Der Schutz kostet 1 ms beim Laden und 0,1 ms je Taste, der Vergleich mit 480.000 Betrugsseiten 0,0007 ms je Anfrage. Beim Öffnen wartete er bis zu 2,5 s auf das Löschen, auch wenn beim
  Schließen schon alles weg war. Zurück blieb der Name besuchter Seiten in einem Protokoll der WebView („Session Storage“), nach hartem Beenden auch der Zwischenspeicher: `Traces.java` räumt das beim nächsten
  Start weg (am vollständigen Android 14 nachgesehen: keine Datei mit dem Namen der Seite mehr).
- **Verlauf:** Ein Tausch stand erst nach der Bestätigung darin; wer die App vorher schloss, fand ihn nicht. Eine gestoppte Überweisung stand nach einem Neustart als „gesendet“ da, obwohl der Abbruch gewonnen hatte.
- **Senden:** Der Knopf auf der Karte sagte direkt nach dem Start nur „wird noch gelesen“; jetzt wartet er und öffnet das Formular.
- **Startmeldung:** „Die App konnte nicht starten, WebView aktualisieren“ kam stur nach 8 s, auch wenn sie nur langsam lud (erster Start nach einem Update, langsames Netz am iPhone).
- **Scanner:** kein großes Abspiel-Zeichen mehr vor dem Kamerabild; ein Hinweis, wenn die Kamera nichts liefert.

## Design-Analyse (25.12.2026, „Bist du mit dem Design Aufteilung etc einverstanden?“)

Alle 182 Ansichten auf 344, 360 und 390 Punkten gemessen. Behoben: 197 Stellen über dem Rand (Stern im Pool-Finder, lange Adresse, Tabellen), 721 zu blasse Texte, gekürzter Betrag im Swap, kleine Tippflächen,
„Entfernen“ rot statt „Auflösen“, Seite „Einstellungen“ im Reiter „Optionen“. `scripts/narrow.mjs` prüft das ab jetzt nach jedem App-Test.
**Dem Nutzer vorgeschlagen, noch nicht entschieden (für 2.1, nicht von selbst bauen):** fünf statt acht Reiter, Positionen in der Übersicht direkt unter dem Gesamtguthaben, Stablecoin-Wächter als eine Zeile.

## Prüfliste für die Test-App am Handy

„Conan Test“ steht neben der echten App und hat eigene Daten. **Nicht die echte Wallet eingeben:** Sonst arbeiten zwei Apps an denselben Positionen.

1. Installieren, öffnen, „Neue Wallet anlegen“, Wörter abfragen lassen. App schließen und wieder öffnen: Fingerabdruck, Wallet noch da.
2. Kleinen Betrag (z. B. 5 $ USDC und etwas ETH auf Base) hinschicken: Kommt die Meldung „Geldeingang“?
3. „Scannen“: Kamera-Frage, QR-Code einer Adresse lesen.
4. Reiter DEXe, einen DEX öffnen: Er muss im eigenen Browser aufgehen, mit „Wallet: …“ in Grün. Verbinden, aber nichts Großes bestätigen.
5. Im Browser eine beliebige andere Seite öffnen: „ohne Wallet“. Schließen, wieder öffnen: Die Seite kennt einen nicht mehr.
6. Auf einer Seite mit Textfeld sechs englische Wörter der Testphrase eintippen (z. B. „test test test test test junk“): Das Feld wird leer, die Warnung kommt.
7. Einen kleinen Betrag an die eigene echte Adresse senden: Vorschau, Bestätigung, Fingerabdruck.
8. App-Icon lange drücken: Kurzbefehle. Blätter nach unten wegziehen, Übersicht nach unten ziehen.
9. Einen Tag liegen lassen: Kommt der Tagesbericht, bleibt der Bot an?

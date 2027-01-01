# Das virtuelle Handy (24.12.2026)

Android 16 läuft in der Cloud-Sandbox **ohne KVM**, mitsamt WebView und unserer App. Damit lässt sich prüfen, was der App-Test in Chromium nicht kann: der Java-Teil (`BrowserPane`, Tresor, Betrugsliste)
und das Update über eine installierte Version.

## Warum es vorher abstürzte

QEMU im Emulator rechnet **`phaddd xmm, xmm` falsch, wenn Quelle und Ziel gleich sind**. Chromiums schnelle Adler-32-Prüfsumme benutzt genau das. Folge: Eigene PNG-Bilder und der V8-Startstand gelten als
kaputt, die WebView beendet sich (SIGTRAP), in jeder App. 87 andere Befehle rechnen richtig (verglichen).

Abhilfe: ein Byte in der WebView **des Testgeräts**. In `adler32` steht vor dem schnellen Weg `cmp [x86_cpu_enable_ssse3], 0; je normal`; aus `je` (74) wird `jmp` (eb), dann rechnet sie auf dem normalen Weg.
Für `system-images;android-36;google_atd;x86_64` (WebView 133.0.6943.137, BuildId `3fed0890…`): `libwebviewchromium.so` liegt unkomprimiert in `webview.apk` ab `0x7b3c000`, das Byte bei `+0x2762937`.
Andere Fassung: „incorrect data check“ im Code suchen, von dort zur Adler-Funktion gehen. **Unsere APK bleibt unverändert.**

## Zweiter Rechenfehler: `NaN | 0` ist hier −1 (25.12.2026)

Der emulierte Prozessor wandelt „keine Zahl“ falsch um: `NaN | 0`, `undefined ^ 1` und `Infinity | 0` ergeben −1, −2, −1 statt 0, 1, 0 (geprüft in WebView 113 und 133, am Rechner und in WebKit richtig). Folge: Der
QR-Baustein bricht mit „glog(-2)“ ab, „Empfangen“ öffnet dort nicht. **Kein Fehler der App.** Zeigt sich auf dem virtuellen Handy ein falscher Wert, zuerst dieselbe Rechnung über CDP dort und mit Node laufen lassen.

## Vollständiges Android 14 (für Sperre, PIN, Bilder)

Die Sparfassung (`google_atd`) kennt keine Bildschirmsperre und zeichnet nichts. `system-images;android-34;default;x86_64` hat beides (WebView 113.0.5672.136, `screencap` geht). Dort liegt `libwebviewchromium.so` in
`webview.apk` ab `0x6f1b000`, das Byte (74 → eb) bei `+0x1913779`. Ohne zweiten Start: `adb root`, geänderte `webview.apk` und Zertifikate nach `/data/local`, dann `stop`, beide mit `mount --bind` einhängen,
`setprop ro.hw_timeout_multiplier 30`, `start`. Nie zwei virtuelle Handys zugleich: Dann kommt keins mehr nach. PIN: `locksettings set-pin 2468`, Eingabe mit `input text` und `input keyevent 66`.

## Ablauf

1. Emulator und Abbild in ein eigenes SDK im Scratchpad laden (13 GB), AVD mit 4 GB RAM. Start: `ANDROID_I_WANT_MY_TCG=yes emulator … -accel off -gpu swiftshader_indirect -qemu -cpu android64,-pclmulqdq,-aes`.
   Erster Start knapp 15 min, später 4 bis 5 min. `-accel tcg,thread=multi` hängt.
2. Sobald adb antwortet, **bevor** Android die WebView vorlädt: `adb root`, geänderte `webview.apk` und die Zertifikate mit `mount --bind` einhängen. Zu spät eingehängt laufen die Anzeigeprozesse mit der alten.
3. Netz: `settings put global http_proxy 10.0.2.2:<port>`, am Rechner ein kleiner Proxy, der Testnamen (`*.conan.example`) selbst beantwortet und den Rest über den Proxy der Session schickt. Nach dem Start fehlt
   manchmal das WLAN: `svc wifi enable; cmd wifi connect-network AndroidWifi open`.
4. Hineinsehen: Auf dem Test-System ist die Entwicklersicht der WebView offen (`adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`, dann CDP). Androids eigene Fenster liest `uiautomator dump`.
   Bilder gibt es nicht, die ATD-Ausgabe zeichnet nichts.
5. **Getippter Text kommt unter Last nicht ganz an** (`input text` verliert Zeichen, 23 von 30 am 24.12.2026), und `uiautomator dump` scheitert dann still: Die alte Datei vorher löschen, den Cursor mit
   einem echten Tipp ins Feld setzen, vorher und nachher zählen. Bester Zeuge ist das Protokoll der App (`AeroNative.storageGet('protokoll')`). `tippen.mjs` macht es richtig. Nie neben App-Test oder Gradle.
6. **Startet das System immer wieder neu** („Can't find service: package“, im Protokoll `WATCHDOG KILLING SYSTEM PROCESS`), war es dem Wachhund zu langsam: als root
   `setprop ro.hw_timeout_multiplier 30; stop; start` (Androids Schalter für langsame Geräte, gilt schon beim Hochfahren; `settings put global system_server_watchdog_timeout_ms` greift erst danach). Erst installieren und starten, wenn als oberste Seite nicht mehr `FallbackHome` dasteht.
7. Alles dauert 50- bis 100-mal so lange wie auf einem Handy: Skripte im Hintergrund laufen lassen und auf Texte warten, nie feste Zeiten.
8. Fragen über CDP stehen hinter der Arbeit der Seite an und warten nach dem Start bis zu 90 Sekunden. Das ist kein Hänger der App (2.3.3 und 2.3.4 gleich).
9. „Bluetooth reagiert nicht“ und ähnliche Fenster des Systems liegen über der App und fangen das Tippen ab: `settings put global hide_error_dialogs 1`.

`browser.mjs`, `tippen.mjs`, `wallet.mjs`, `dex.mjs` und `server.mjs` hier sind die Skripte vom 24.12.2026 (Pfade ins Scratchpad anpassen).
Vom 26.12.2026: `seiten.mjs` (App neu starten, alle Seiten öffnen), `schau.mjs '<ausdruck>'` (eine Frage an die Seite), in `wallet.mjs` die Schritte `trader` und `pruefen`.

## Geprüft (24.12.2026, alles bestanden)

Seite ohne und mit Wallet, Tracker, Betrugsseite direkt und über eine Weiterleitung, Seite nur ohne https, falsches Zertifikat direkt und umgeleitet, langsame Seite (Adresse bleibt bei der sichtbaren), Links für
andere Apps, Spuren nach dem Schließen, Seed-Phrase getippt, „Wallet erlauben“, Unterschrift abgelehnt und gegeben, Reiter DEXe öffnet fables.fi im eigenen Browser, neue Wallet im Android-Keystore, Neustart, **Update von
1.70.2 auf 2.0** (Tresor, Einstellungen, Bot, Verlauf). Nicht geprüft: Kamera, Fingerabdruck, Vibration, Kurzbefehle.

**25.12.2026, vollständiges Android 14:** Sperre beim Start, beim Verlassen während der PIN-Frage und nach fünf Minuten mit offener Seiten-Frage, Kamera-Erlaubnis und Verhalten bei einer Kamera ohne Bild (die nachgespielte
liefert keins), Spuren des Browsers nach Schließen und nach hartem Beenden. Nach einem Neustart des Handys: erst `stop`, `setprop ro.hw_timeout_multiplier 30`, `start`, sonst beendet Android die App nach 5 s ohne Antwort.
Die PIN des Sperrbildschirms nimmt nur Tipps auf die Ziffern an, `input text` verliert dort die erste; `settings put system screen_off_timeout 1800000` hält den Bildschirm an.

**25.12.2026, Update 2.0.0 → 2.0.1** (dasselbe Android 14): Wallet, Verlauf und Protokoll waren da, kein Fehler im Protokoll. Dabei gelernt: Mit gesetzter PIN zeigt Android nach einem Neustart keine App („Activity class
does not exist“), bis sie eingegeben ist: `locksettings clear --old <pin>`. adb meldet die ersten vier Minuten „offline“, das ist normal. Installieren dauert über eine Minute (Zeitlimit 300 s). Mit `nice` oder
neben einem App-Test kommt das Handy nicht hoch.

**25.12.2026, Update 2.0.1 → 2.1.0** (dasselbe Android 14): Wallet, Verlauf und Protokoll da, kein Fehler im Protokoll, alle Seiten des neuen Designs offen (Positionen, Finden, DEXe, Swap, Bots, Verlauf, Optionen), keine
kaputte Karte. Dabei gelernt: Beim ersten Hochfahren blieb adb „offline“; beenden und neu starten half. `ro.hw_timeout_multiplier` wirkt erst nach `stop` und `start`; ohne das bricht das erste Installieren mit
„Broken pipe“ ab. Vom Einschalten bis „fertig“ etwa 25 Minuten.

**26.12.2026, Update 2.1.0 → 2.1.1** (dasselbe Android 14): Der Tresor ist Byte für Byte derselbe und geht auf, die Adresse ist die, die 2.1.0 notiert hatte; Einstellungen, drei Bots im Testmodus, Verlauf und der Beginn der
Gewinnanzeige sind da, nach einem Neustart ebenso. Alle Seiten offen (Positionen, Pools mit APR je Range, Vaults, ETFs, DEXe, Swap, Bots, Verlauf, Optionen), kein Fehler außer dem bekannten „glog(-2)“ beim QR-Code. Dabei gelernt:
- **`stand` vergleicht nur, was es findet:** Steht vorher und nachher `undefined` da, meldet es „alles wie vorher“. Die Adresse steht in `daten/geldeingang` (mit der Uhrzeit, seit wann), der Tresor lässt sich mit `md5sum` vergleichen.
- Token eines Bots sind Adressen als Text, keine Objekte. Einen falsch angelegten Bot lässt die App weg, ohne etwas zu sagen; das Skript hatte ihn deshalb bis hierher nie geprüft.
- Nach einer Stunde braucht jede Frage an die Seite über eine Minute. Ob die neue Fassung mehr rechnet, misst man am Rechner (`Performance.getMetrics`, 20 Sekunden je Seite, alte und neue Fassung), nicht hier.

**26.12.2026, Browser und Bilder von 2.2.0** (dasselbe Android 14, `browser-tabs.mjs`): Minimieren und Wiederkommen ohne neues Laden (Text, Scrollstand und Zähler der Seite bleiben), Zurück-Taste, neuer Tab aus einem Link,
Tab-Liste, Suche auf der Seite, Schriftgröße, Desktop-Ansicht, Ziehen zum Neuladen, höchstens vier wache Seiten, Aufwachen eines geschlafenen Tabs, Schließen, Bilder von NFTs. Alles bestanden, kein Fehler im Protokoll.
Dabei gefunden und behoben: (1) Arweave leitet ohne „https:“ weiter, die App folgte dem nicht; (2) bei offenem Browser war die App dahinter für ein Vorleseprogramm erreichbar (`Layers.java`); (3) wer Arweave nach JSON
fragt, bekommt die Weiterleitung als eigene JSON-Antwort ohne Kopfzeile: Angaben über Arweave fehlten, in der Web-App ebenso.
Gelernt: Es nimmt nur APKs mit dem Schlüssel der installierten Fassung, sonst `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; für Proben mit einem eigenen Wegwerf-Schlüssel signieren (`apksigner sign --ks …`), nie mit dem echten. Der erste
Start der App braucht rund 240 s, ein Bild 110 s, die Suche 10 min: ein ✘ zuerst einzeln wiederholen. `<name>.arweave.net` ist aus der Cloud nicht erreichbar, `server.mjs` kann solche Namen mit einem eigenen Zertifikat selbst beantworten.
**Bilder laden nebeneinander** (`stau`): Acht langsame Bilder brauchten zusammen so lang wie eines, Bilder daneben waren vorher da. Der erste Versuch maß nichts, weil das „langsame“ Bild schon im Bildspeicher der App lag: vor
jeder Messung des Ladens `cache/bilder` leeren (`adb root`). `browser-tabs.mjs` braucht `server-arweave.mjs` (spielt die Namen unter arweave.net mit eigenem Zertifikat) und in `cdp.mjs` `WEILE` (alle Fristen mal so viel).

**27.12.2026, Update 2.2.0 → 2.3.0** (dasselbe Android 14, `update-probe.sh`, danach `daten-vergleich.py`): Tresor, Einstellungen, Verlauf und die Stände der Bots Byte für Byte gleich, keine Datei weg. Alle Seiten offen, Lern-Trader und Portfolio-Trader rechnen und zeigen ihren „Plan“,
kein Fehler im Protokoll. Dauer nach dem Hochfahren etwa eine Stunde. Dabei gelernt:
- `stand` und `pruefen` warten auf die Übersicht. Läuft die App schon und steht auf einem anderen Reiter, endet das mit „Zeit um: Übersicht“: vorher `am force-stop`.
- Mit `WEILE=5` braucht `pruefen` für beide Trader über 30 Minuten. Reicht die Zeit nicht, zeigt `schau.mjs`, was gerade auf der Seite steht.
- Bots, die das Skript anlegt, haben keine Namen für ihre Token und zeigen Adressen. Bots aus der App haben sie immer.

## Nur dort gefunden

- Die Namen besuchter Seiten blieben nach dem Schließen des Browsers in „Session Storage“ stehen.
- „Die App konnte nicht starten“ erschien, obwohl sie nur langsam lud.
- Ohne Netz gestartet, fehlte die Betrugsliste und wurde erst nach 15 min wieder geholt; so lange lief alles ungeprüft.
- Das Einlesen der 480.000 Namen prüfte jeden mit einem Muster (Regex): viele Sekunden Volllast.
- Ein Eintrag, der sich nicht zeichnen lässt, leerte die ganze App.
- Das Fenster zum Signieren nannte bei EVM weder Seite noch Konto.
- Die Positionssuche zeichnete beim Start die ganze Seite über zwanzigmal neu.

**30.12.2026, Update 2.3.0 → 2.3.2** (dasselbe Android 14, `wallet.mjs` mit `trader`, `stand`, `pruefen`, `fehler`): Tresor, Einstellungen, Verlauf und bekannte Token danach unverändert, jede Seite offen, keine Fehler der Seite.
Gefunden: Bots schalteten sich aus, wenn ein Dienst schwieg (der Java-Teil lässt die Anfrage scheitern, die Tests spielten einen Status 0 nach), und die Seite eines Bots sagte nicht, dass der Hintergrund aus ist. Beides hätte kein Test am Rechner gezeigt.
Gelernt: (1) Der nachgestellte Prozessor rechnet falsch: `NaN|0` ist dort −1 statt 0, `undefined^1` −2. Deshalb scheitert das Zeichnen von QR-Codes (`glog(-2)`), auf echten Handys nicht. (2) api.hyperliquid.xyz ist in dieser Umgebung gesperrt:
Bots, die Kurse von dort brauchen, sagen „Keine Verbindung“. (3) Ein Hintergrund-Befehl lebt höchstens zwei Stunden, danach ist das Handy weg. (4) Ein Schritt, der ✔ schreibt, muss auch wirklich nachsehen: `wallet.mjs` hielt „Wird geladen …“ für die fertige App.

**01.01.2027, Update 2.3.2 → 2.3.3** (dasselbe Android 14, `update-probe.sh`, `daten-vergleich.py`): Tresor, Einstellungen, Verlauf und das Gelernte der Trader Byte für Byte gleich; weg ist nur `positionSearch`, das 2.3.3 absichtlich durch `walletStand` ersetzt. Lern-Trader und Portfolio-Trader rechnen weiter und zeigen ihren Plan, jede Seite offen, keine Fehler.
Die einzige Änderung am Java-Teil (`Http.java` darf Meteora fragen) mit `anfrage.mjs` geprüft: Meteora antwortet, eine fremde Adresse lehnt er ab. Vom Einschalten bis fertig eine Stunde und 20 Minuten.
Gelernt: (1) Keine PIN setzen, wenn es nicht um die Sperre geht: Davor lag der Sperrbildschirm, die Seite galt als verdeckt (`document.visibilityState` „hidden“) und zeichnete nicht neu; es sah aus, als rechne der Bot nicht. `locksettings clear --old 2468; locksettings set-disabled true; svc power stayon true`.
(2) Als Netz genügt der Proxy der Session: `settings put global http_proxy 10.0.2.2:<port aus HTTPS_PROXY>`. (3) Geänderte WebView ohne zweiten Start: nach dem ersten Lebenszeichen von adb `stop`, `webview.apk` holen, Byte 142796665 auf `eb`, beides einhängen, `start`.

**01.01.2027, Update 2.3.4 → 2.4.0** (dasselbe Android 14, `start.sh`, `update-240.sh`, zusammen 32 Minuten): Adresse, Einstellungen, Bots und Verlauf wie vorher, alle Seiten offen, keine Fehler. Beim Vergleich mit dem Protokoll vom Mal davor fiel auf, dass „Finden“ weniger Pools hatte:
das Verzeichnis kam auf dem langsamen Gerät nicht mehr an die Reihe (behoben, `notes/tempo/README.md`).

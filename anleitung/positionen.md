# Positionen in der App

[Zurück zur Übersicht](../README.md)

## Aufbau der App

Beim Start zeigt die App kurz ihr Logo, das Foto von Conan, mit dem Namen „Conan Money“ (antippen
überspringt das). Seit 2.1.0 gibt es unten **fünf Reiter** (vorher acht):

| Reiter | Was dort steht |
|---|---|
| **Übersicht** | Oben das Konto mit dem Stand des Bots („Bot läuft · geprüft 18:09“); antippen öffnet den Schalter „Bot im Hintergrund“, die Chains und die Konten. Rechts die **Uhr** (Verlauf) und das **Zahnrad** (Optionen). Darunter das Gesamtguthaben mit Gewinn und Kurve über 24 h, 7 T, 30 T oder alles (antippen zeigt, woraus es besteht), Empfangen, Senden, Scannen und Browser, dann was zu tun ist, **alle Positionen**, alle Token, Vaults, Rewards bei Merkl, Solana und die letzten Vorgänge |
| **Positionen** | Wert und Gewinn aller Positionen mit Zeitraum (24 h, 7 T, 30 T, 1 J, Alles), offene Erträge, Ertrag pro Tag, wie viele im Bereich sind; darunter jede Position (siehe unten). „Anlegen“ führt zu einer neuen, einer vorhandenen oder zur Suche in der Wallet |
| **Finden** | Umschalter **Pools, Vaults, ETFs und Aktien, DEXe**. Pool-Finder wie KyberSwap Earn: nur Pools, in die der Bot einzahlen kann, aus sechs Quellen (DefiLlama, KyberSwap Earn, Merkl, GeckoTerminal, Chain, DexScreener). „DEXe“ zeigt alle DEXe als Kacheln, dazu den gewählten: Chains, was der Bot dort verdient, „Öffnen“ (Seite im Browser der App), vorhandene Position hinzufügen, suchen |
| **Swap** | **Tauschen** auf den EVM-Chains, auf Solana und HyperCore („Du zahlst“, „Du bekommst“ mit Kurs schon beim Tippen, der beste Weg automatisch, die letzten Tausche darunter) und **Bridge** zwischen Chains |
| **Bots** | Not-Aus für alle, offene Vorschläge, der Stablecoin-Wächter und eine **Zeile je Bot**, getrennt nach „Mit echtem Geld“, „Ohne echtes Geld“ (Testmodus, Meldungen, ein Lern-Trader, der noch übt), „Aus“ und „Erledigt“. Antippen öffnet die Seite des Bots; „Neuer Bot“ zeigt die Vorlagen |

Ein Punkt an einem Reiter zeigt, dass dort etwas zu tun ist (eine angehaltene Position, ein Update, ein Vorschlag
eines Bots), der Punkt am Zahnrad eine fehlende Berechtigung. Die Zurück-Taste des Handys führt von einer Seite zurück
zu der, von der sie kam, und dann zur Übersicht.

**Eine Position** zeigt ohne Antippen das Wichtigste: Paar, DEX, Chain und Modus, Wert und Gewinn, die Range als Balken
mit unterem Ende, Preis und oberem Ende, was offen ist, die APR und den Ertrag pro Tag, dazu „Abholen“ und „Erhöhen“.
Liegt der Preis außerhalb, wird der Punkt gelb, es steht da, auf welcher Seite, und „Neu aufstellen“ ist der erste Knopf.
Nennen andere Pools einen anderen Preis als der Pool der Position (mehr als 2 % und seine Gebühr daneben), wartet der Bot, und dort steht, warum (ab 2.3.3,
siehe „Weggesprungener Preis“ in [Was der Bot genau macht](ablauf.md)). Auch vor „Erhöhen“ und „Neu aufstellen“ steht es da.
Kostet der Tausch beim Neuaufstellen gerade zu viel, wartet der Bot ebenfalls und sagt, wie viel es wäre (ab 2.4.2, „Kein teurer Tausch“ dort).
Alles Weitere liegt hinter **„Mehr“**: Verringern, Auflösen, Gewinn und Verlust genauer, Range, Modus, Staken oder
Gebühren, Auto-Compound, besserer Pool, Zusammensetzung, Verlauf, Schutz und Einstellungen.

**Die Seite eines Bots** zeigt den Stand, den nächsten Schritt, was er bisher tat, den Modus (Testmodus, Vorher fragen,
Automatisch; umstellen geht dort, „Automatisch“ nur nach Rückfrage und mit Fingerabdruck oder PIN) und seine Limits. „Was
er tut“ und der Verlauf sind zugeklappt.

**Pools, Vaults und Fonds** sind eine Zeile je Eintrag; antippen zeigt alles dazu mit den Knöpfen. Was Geld kostet oder
gefährlich ist (Gebühr eines Hooks, Transfergebühr, Hebel, fast leerer Pool, Gamble), steht immer da, auch zugeklappt.
Kategorie, Reihenfolge und Chain stehen über der Liste, alles andere hinter dem Filter-Knopf; was dort gesetzt ist, steht
als Chip über der Liste.

**Eine Token-Liste für alles:** EVM-Chains, Solana und HyperCore stehen zusammen, der größte Wert zuerst. Derselbe Coin auf
mehreren Chains ist eine Zeile („USDC · Base, Solana“); antippen zeigt, wie viel wo liegt. Zusammengezählt wird nur, was
die App an der Adresse als echt kennt, nie nach dem Namen.

**Farben:** Blau ist alles, was man antippt, Grün und Rot stehen nur für Gewinn und Verlust, Gelb nur für Warnungen (von
1.45.0 bis 2.0.1 hatte jeder Bereich seine eigene Farbe).

Das **Protokoll** auf der Seite „Verlauf“ ist nach Tagen gegliedert. „Wichtiges“ blendet die reinen Infozeilen aus.
Transaktionen erscheinen als kurzer Link („Tx 0x1234…abcd“, antippen öffnet den Block-Explorer), lange Zahlen sind
gerundet.

## Positionen auf aero.xyz anlegen (Browser der App)

Auf der Übersicht auf **Browser** tippen (ab 1.16.0; die Liste nennt alle Seiten, die die Wallet
der App von selbst bekommen: die Seiten der DEXe, DefiLlama und LlamaSwap, dazu ein Feld für jede andere Adresse; dort fragt
dich der Browser erst, ob die Seite die Wallet benutzen darf, siehe [Wallet](wallet.md)) oder unter „Finden“ → „DEXe“ (Aero ausgewählt) bei aero.xyz auf „Öffnen“. Im Browser
der App wechselt das Menü ☰ zwischen diesen Seiten. Es öffnet sich aero.xyz in einem Browser innerhalb
der App, und die Wallet der App ist dort die Wallet: Auf aero.xyz „Connect“ bzw. „Verbinden“ wählen und
**Conan Money** (bis 1.4.0 „Aero-Bot“, oder „Browser Wallet“) nehmen. Dann geht dort alles wie mit MetaMask, auf jeder Chain, die
aero.xyz anbietet: Netzwerk wechseln, tauschen, Position anlegen, staken.

- **Jede Transaktion und jede Signatur** zeigt die App vorher in einem eigenen Fenster an, in Klartext,
  z. B. „Neue Position WETH/USDC, Einsatz bis zu 0,5 WETH + 1.500 USDC, Range 2.900 – 3.300“ oder
  „Freigabe: unbegrenzt USDC für den Positionsmanager von Aero“, mit Netzwerk und höchsten Gaskosten. Erst
  nach „Senden“ bzw. „Signieren“ geht etwas raus, „Ablehnen“ bricht ab. Ungewöhnliches ist gelb markiert:
  ein Vertrag, den die App nicht kennt, Geld an eine andere Adresse, eine Anmeldung für eine andere Seite.
  Dieses Fenster zeichnet die App selbst, die Webseite kann es nicht nachmachen oder verdecken.
- Transaktionen, die fehlschlagen würden, bietet die App gar nicht erst an.
- **Signaturen für Hyperliquid (nach 1.63.0):** Seiten auf HyperEVM wie ramses.xyz lassen vor dem Anlegen einer Position
  oft „große Blöcke“ einschalten und zeigen dafür nur eine Prüfsumme. Die App erkennt diese Aktion und nennt sie beim Namen.
  Bei jeder anderen Hyperliquid-Aktion warnt sie, dass sich der Inhalt nicht lesen lässt.
- **Neue Position:** Sobald die Transaktion bestätigt ist, nimmt die App die Position von selbst auf, auch
  wenn aero.xyz sie im selben Schritt stakt (dann liegt sie nie in der Wallet, sondern gleich im Gauge). War
  die App zu, bevor die Transaktion bestätigt war, schaut sie beim nächsten Start noch einmal nach (die
  Browser-Transaktionen der letzten 7 Tage aus dem Protokoll). Nach dem
  Schließen des Browsers (✕ oder Zurück) fragt sie, wie der Bot die Position verwalten soll: **Automatisch**
  oder **Nur beobachten**, Range beim Rebalance **wie jetzt** oder eine andere Breite (±0,5 / 1,5 / 3,5 / 10 %
  oder eigene Werte), Erträge staken oder nicht, wie oft compoundet wird. „Übernehmen“, und bei
  „Automatisch“ schaltet die App den Bot im Hintergrund gleich mit ein. Ab dann läuft alles von selbst.
- Bot und Browser senden über dieselbe Wallet nacheinander, nie gleichzeitig, damit sich ihre
  Transaktionen nicht in die Quere kommen.
- Von selbst bekommen die Wallet nur die Seiten aus der Liste (die DEXe, DefiLlama und LlamaSwap). Ab 2.0.0 öffnet der Browser auch
  jede andere `https`-Seite; dort fragt er dich erst, bevor sie die Wallet sieht. So ist es auch bei communityv3.org, agni.finance,
  aerodrome.finance und velodrome.finance (warum, steht unter [DEXe und Chains](dexe.md)).

## Mit Seiten verbinden: WalletConnect (ab 1.25.0)

Auf dem **iPhone** öffnen sich die DEX-Seiten in Safari, und dort gibt es die Wallet der App nicht: Die Seiten
fragten nach MetaMask oder Phantom, und „WalletConnect“ führte zu nichts. Ab 1.25.0 ist die App selbst eine
WalletConnect-Wallet (EVM und Solana). So meldest du dich an, z. B. auf aero.xyz, pancake.xyz oder jup.ag:

1. Auf der Seite in Safari „Connect“ bzw. „Wallet verbinden“ antippen und **WalletConnect** wählen.
2. Unter dem QR-Code **„Copy link“** (bzw. das Kopier-Symbol) antippen.
3. In Conan Money: Optionen (oder unter „Finden“ → „DEXe“ unter der Karte des DEX) → **„Mit Seiten verbinden“** →
   „Mit einer Seite verbinden“ → **„Link einfügen“**.
4. Die App zeigt, wer sich verbinden will (Name und Adresse, so wie die Seite sie angibt; eine Seite, die die App
   nicht kennt, ist gelb markiert) und mit welchen Chains. „Verbinden“, dann zurück zu Safari: Die Seite ist mit
   deiner Adresse angemeldet.
5. **Jede Transaktion und Signatur** der Seite kommt in die App: Nach „Swap“, „Einzahlen“ usw. auf der Seite zur App
   wechseln. Dort steht dieselbe Prüfung wie im Browser der Android-App (Klartext, gelbe Warnungen, Simulation bei
   Solana), bestätigt mit Face ID / Touch ID bzw. Fingerabdruck, dann zurück zur Seite. Solange die App im
   Hintergrund ist, wartet die Anfrage beim Relay von WalletConnect und erscheint, sobald du die App öffnest.
6. Unter „Mit Seiten verbinden“ stehen alle verbundenen Seiten; **„Trennen“** meldet die App dort ab. Eine
   Verbindung gilt 7 Tage. Positionen, die du so auf einer Seite anlegst, nimmt die App von selbst auf (wie aus dem
   Browser).

Auf **Android** geht das ebenso, für Seiten außerhalb des Browsers der App (z. B. in Chrome); im Browser der App
bleibt die Wallet wie bisher direkt in der Seite. Die App bringt eine Projekt-ID für WalletConnect mit (Reown, der
Betreiber von WalletConnect, verlangt eine); unter „Eigene Projekt-ID“ lässt sich eine andere eintragen. Über den
Relay laufen nur verschlüsselte Nachrichten zwischen App und Seite, der Schlüssel bleibt in der App.

## Positionen und Modus

Positionen, die du im Browser der App anlegst, kommen von selbst (siehe oben). Ältere Positionen oder solche,
die du mit MetaMask angelegt hast, fügst du unter **„Vorhandene Position hinzufügen“** hinzu: Netzwerk wählen,
die Nummer eintragen (sie steht auf aero.xyz bei der Position, z. B. `#12345`) und „Hinzufügen“. Danach
fragt die App wie oben, wie der Bot sie verwalten soll. Alle Positionen der Wallet findet **„Positionen der Wallet
suchen (alle DEXe, auch gestakte)“**; ab 1.22.0 auch die in einem Gauge von Aero oder up. gestakten (deren NFT liegt
im Gauge, nicht im Wallet). **Ab 1.25.0 sucht die App bei jedem Start** von selbst
(**ab 2.3.3** auch bei jedem Zurückkommen und jede Minute, solange sie offen ist, siehe „Zwei Geräte, ein Stand“) alle Positionen der Wallet auf allen DEXen
und Chains, auch die gestakten, auf Android wie auf dem iPhone, und übernimmt neue im Modus „Nur beobachten“. Eine Position, die du **von Hand entfernt**
hast, holt die Suche nicht zurück; fügst du sie selbst wieder hinzu, gilt das nicht mehr. Ebenso die Positionen der
Solana-Wallet (Orca, Raydium). Du kannst
beliebig viele Positionen hinzufügen, auch auf verschiedenen Chains. Jede hat einen eigenen **Modus**:

- **Aus:** Der Bot lässt sie in Ruhe.
- **Nur beobachten:** Der Bot prüft und schreibt ins Protokoll, was er tun würde, sendet aber nichts.
- **Automatisch:** Der Bot rebalanced und compoundet selbst. Lass ihn vorher eine Weile beobachten.

„Jetzt neu aufstellen“ rebalanced sofort, auch wenn die Position gerade im Bereich ist.

**„Auflösen“ (ab 1.16.0):** Der Bot holt die Position aus Gauge bzw. Farm, zieht die ganze Liquidität ab, sammelt
Gebühren und Rewards ein und legt keine neue an. Unter „Auszahlen als“ wählst du: beide Token behalten, alles in einen
Token des Paars (der Bot tauscht im Pool der Position; läge der Tausch mehr als 5 % unter dem Marktkurs, bleibt der
Token im Wallet) oder, ab 1.19.0, **in einen beliebigen anderen Token** (siehe „Zap“ unten). Danach ist die Position
aus der App und steht auf der Seite „Verlauf“ unter „Beendete Positionen“; ihr Ergebnis zählt weiter im Gewinn/Verlust.
Läuft die Mindest-Stakezeit noch, nennt der Dialog die AERO, die verfallen. Bestätigt wird mit Fingerabdruck/PIN.
„Schutz“ an derselben Karte legt einen Positions-Schutz an (siehe Bots).

**Erhöhen, Verringern, Abholen (ab 1.19.0):** Unter der Range jeder Position stehen drei Knöpfe. Alle drei laufen in
jedem Modus (auch „Nur beobachten“), sofort bei der nächsten Prüfung, und werden mit Fingerabdruck/PIN bestätigt.

- **Erhöhen:** Du zahlst Token aus dem Wallet ein, entweder beide Token des Paars oder **einen beliebigen Token** der
  Wallet auf dieser Chain (Zap in). Ein Token des Paars geht direkt hinein: Der Bot tauscht den passenden Teil im
  Pool ins Verhältnis der Range, wie beim Compound. Der Gas-Coin (ETH) wird 1:1 umgewandelt, wenn der Pool WETH hält.
  Jeder andere Token wird zuerst über den besten Weg (alle DEXe und Aggregatoren) in den Token des Paars getauscht,
  der mehr bringt, dann zahlt der Bot ein; die App fragt einmal für beide Schritte. Offene Gebühren bzw. Rewards und
  der Rest im Wallet kommen mit hinein, die Range bleibt.
- **Verringern:** Ein Anteil der Liquidität (10, 25, 50, 75 % oder frei; 100 % öffnet „Auflösen“) kommt mit allen
  offenen Gebühren ins Wallet, die Position bleibt mit dem Rest in derselben Range. „Auszahlen als“ wie beim Auflösen.
- **Abholen (Claim):** Gebühren und Rewards kommen ins Wallet, ohne sie wieder einzuzahlen (das macht „Compound“). Die
  Position bleibt, wie sie ist, gestakt bleibt gestakt: Bei Aero zahlt der Gauge die AERO über `claimEmissions`
  aus, bei up. über `getReward`, bei Blackhole und Thena die Farm (die Position bleibt in der Farm), bei Pharaoh
  kommen Gebühren und PHAR zusammen.

**Mindest-Stakezeit (Aero):** Der Gauge kann eine gestakte Position nicht erhöhen oder verringern; dafür muss sie kurz
heraus und danach wieder hinein. In der Mindest-Stakezeit verfielen dabei die AERO seit dem Staken. Erhöhen und
Verringern warten deshalb bis zu ihrem Ende (die Karte zeigt „Erhöhen wartet …“ mit „Abbrechen“), außer du wählst im
Dialog „Nicht warten“. Abholen wartet immer, denn vorher zahlte der Gauge nichts aus.

**Zap (ab 1.19.0):** Beim Auflösen, Verringern und Abholen lässt sich alles Ausgezahlte in einen beliebigen Token
tauschen: den Gas-Coin, einen Stablecoin, einen Token der Wallet oder einen aus der Token-Liste („Anderen Token
wählen …“). Der Bot zahlt erst aus (bei einem Ziel außerhalb des Paars tauscht er die Rewards nicht mehr in die Token
des Paars), dann tauscht die App jeden Token über den besten Weg. Die Aufträge stehen im Speicher der App, bis sie
erledigt sind; die Übersicht zeigt „Tausch der Auszahlung läuft“. Ein Token, der weniger als das Doppelte seines Gases
wert ist oder beim Tausch mehr als 3 % verlöre (dünner Pool), bleibt im Wallet; scheitert ein Tausch dreimal, bleibt
der Token ebenfalls im Wallet und du bekommst eine Meldung.

**Geschlossene Positionen verschwinden von selbst (ab 1.2.4):** Schließt du eine Position auf aero.xyz, ziehst du
ihre ganze Liquidität ab oder schickst du sie an eine andere Wallet, merkt die App das bei der nächsten Prüfung und
nimmt sie aus Übersicht und Positionen, mit einer Benachrichtigung („🗑️ Entfernt · …“). **Ab 2.3.3** genügt dafür, dass
zwei Knoten der Chain dasselbe sagen oder einer zweimal im Abstand von 20 Sekunden; vorher dauerte es drei Minuten.
Ein Knoten, der nicht antwortet, zählt dabei nie als „nicht mehr da“. Eine leere Position, die der Bot verwaltet, bleibt
noch ein paar Minuten mit dem Hinweis **„Nicht mehr da“** stehen, falls du sie wieder füllst. Während eines Rebalance
oder Compound entfernt die App nie etwas. Auf der Chain ändert das Entfernen nichts, Tokens im Wallet bleiben, wo sie
sind.

**Zwei Geräte, ein Stand (ab 2.3.3):** Benutzt du dieselbe Wallet auf zwei Geräten, zum Beispiel in der Android-App und in
der Web-App auf dem iPhone, zeigen beide dieselben Positionen. Beim Start, beim Zurückkommen, beim Ziehen zum
Neuladen und jede Minute vergleicht die App, was sie zeigt, mit den Chains (auch mit Solana). Was auf dem anderen Gerät geschlossen
wurde, geht; was dort neu aufgestellt wurde, kommt und führt Gewinn/Verlust, Range-Einstellung, Schutz und Bots der alten
Position fort. Unter den Positionen steht **„Mit der Wallet abgeglichen: 14:35 Uhr“**. Antwortet eine Chain gerade nicht, steht das dort in
Gelb: Dann kann alt sein, was die App dort zeigt.

- **„Automatisch“ bitte nur auf einem Gerät einschalten.** Neue Positionen kommen auf dem anderen deshalb immer in „Nur beobachten“ an.
- **Was die Chain nicht weiß, bleibt auf jedem Gerät für sich:** der Gewinn seit Beginn der Aufzeichnung, die Bots, der Verlauf, Favoriten und
  Einstellungen. Mitnehmen lässt sich das mit der Sicherungsdatei (Optionen → Sicherung).

„Position entfernen“ nimmt sie nur aus der App, auf der Chain bleibt sie, wie sie ist. Ist bei ihr gerade
ein Rebalance oder Compound nicht fertig, warnt die App: Wer dann „Trotzdem entfernen“ wählt, findet die schon
abgezogenen Tokens im Wallet, der Bot kümmert sich nicht mehr darum. Besser erst fertig laufen lassen.

Dasselbe gilt, wenn du mitten in einem Rebalance oder Compound eine Position von „Automatisch“ auf „Aus“
oder „Nur beobachten“ stellst oder den Bot ganz ausschaltest: Die App fragt nach, denn der Vorgang bleibt
dann stehen, und die schon abgezogenen Tokens liegen im Wallet, bis der Bot wieder automatisch läuft.

## Im Hintergrund laufen lassen

Auf der Übersicht **„Bot im Hintergrund“** einschalten. Dann läuft ein Hintergrunddienst mit einer festen
Benachrichtigung, und Android weckt den Bot im eingestellten Intervall: bei geschlossener App, bei
gesperrtem Bildschirm und nach einem Neustart des Handys. Die Benachrichtigung zeigt nach jeder Prüfung den
Stand, z. B. „2 Positionen · alle im Bereich · APR 383 % · geprüft 14:05“.

Die Berechtigungen, die der Bot dafür braucht, stehen unter Einstellungen, jeweils mit einem Knopf, der
direkt zur passenden Einstellung führt. Fehlt eine, zeigt die Übersicht sie auch unter dem Schalter:

| Berechtigung | Wozu |
|---|---|
| Benachrichtigungen | Meldungen zu Rebalance, Compound und Fehlern, und die Anzeige des laufenden Dienstes |
| Akku-Optimierung aus | sonst beendet Android den Bot im Standby |
| Genaue Weckzeiten | Prüfung pünktlich im Intervall |
| Handy wach halten (optional) | reagiert auch im Tiefschlaf sofort, braucht aber deutlich mehr Akku. Jede Prüfung verlängert es um 2 Stunden: Prüft der Bot nicht mehr, darf das Handy von selbst wieder schlafen |
| Apps aus dieser Quelle installieren | nur für Updates in der App; Android fragt beim ersten „Jetzt aktualisieren“ |

**Rebalance mit geschlossener App (ab 1.11.1):** Ein Rebalance läuft auch bei ausgeschaltetem Bildschirm in einem
Zug durch.

- **Wach während des ganzen Laufs:** Das Handy bleibt wach, solange der Lauf vorankommt; jede Anfrage ans Netz
  verlängert die Zeit. Bis 1.11.0 hielt die App das Handy fest 12 Minuten wach. Ein längerer Lauf schlief mitten im
  Rebalance ein, und jeder Weckruf dazwischen kürzte die Zeit auf eine Minute. Der Rebalance kam dann nur noch eine
  Minute in fünf voran, bis jemand die App öffnete.
- **Wartezeiten auf der Uhr des Handys:** Ist die App zu, verzögert Android die Wartezeiten der Seite, auf der der
  Bot läuft (z. B. „in 2 s noch einmal versuchen“ oder „auf die Bestätigung warten“), oft auf eine Minute. Die
  App wartet deshalb über einen Timer des Handys.
- **Hängt ein Lauf, startet die App den Bot neu:** Kommt ein Lauf 5 Minuten lang nicht weiter oder dauert er über
  45 Minuten, startet der nächste Weckruf (oder das Öffnen der App) die Seite des Bots neu. Er macht dann am
  gespeicherten Stand weiter; das Protokoll nennt den Grund. Bis 1.11.0 überging die App jeden Weckruf, solange ein
  hängender Lauf „beschäftigt“ war.

Bei Xiaomi, Samsung, Huawei, Oppo & Co. zusätzlich in den App-Einstellungen unter Akku „Keine
Einschränkungen“ wählen und „Autostart“ erlauben, falls es das gibt. Die App braucht Internet über WLAN
oder mobile Daten. Ist die Verbindung weg, versucht sie es bei der nächsten Prüfung wieder. Ein
angefangener Rebalance geht danach an derselben Stelle weiter.

## Wert der Position (ab 1.3.0)

Unter **„Wert“** steht, woraus er besteht, jeweils in Dollar und als Anteil:

- **In der Position:** die beiden Tokens, die gerade in der Position (und gestakt im Gauge) stecken, z. B.
  „0,31 EURC (0,33 $) + 0,80 USDT (0,80 $)“. Das ist dieselbe Zahl, die aero.xyz als „Total deposit“ zeigt.
- **Rest im Wallet:** was der Bot beim letzten Rebalance oder Compound nicht unterbringen konnte. Er gehört zur
  Position und zählt im Gewinn/Verlust mit. Ab 3 % zahlt der Bot ihn von selbst nach (siehe oben).
- **Offene Rewards** (gestakt) bzw. **offene Gebühren** (ungestakt).

**Neu in 1.66.2: Alle Beträge stehen in Dollar,** auch bei Token, die nur in einem Pool mit ungewöhnlicher Gebühr oder nur gegen
einen Stablecoin handeln. Vorher fand die App für solche Token keinen Kurs und zeigte Wert, Gewinn und Gebühren dann in einem
der beiden Token (zum Beispiel in kHYPE), die APR stand auf 0 %. Jetzt nimmt sie den Pool der Position selbst, die Pools mit
dem meisten Geld und zur Kontrolle den Marktkurs von DexScreener. Ist gerade kein Kurs zu bekommen, bleibt der letzte bis zu
einer Stunde stehen; danach steht „–“ statt eines falschen Werts.

Bis 1.2.5 stand dort „Bestand“ nur mit den Tokens der Position, während „Wert“ den Rest im Wallet mitzählte. Daher
konnte z. B. „Wert 6,38 $“ neben „Bestand ≈ 1,13 $“ stehen.

## Staken oder Gebühren (ab 1.3.0)

Unter dem Range-Balken steht der Schalter **„Erträge“**: **AERO-Rewards (staken)** oder **Gebühren (entstaken)**. Daneben
siehst du die APR beider Wege, und die App sagt, welcher gerade mehr bringt. Ein Tippen auf den anderen Weg fragt
nach und stellt dann sofort um:

- **Entstaken:** Der Bot holt die Position aus dem Gauge. Die AERO-Rewards gehen ans Wallet, er tauscht sie in die
  Pool-Tokens und zahlt sie zusammen mit dem Rest im Wallet ein. Danach verdient die Position Handelsgebühren.
  Läuft die Mindest-Stakezeit des Gauges noch, verfallen die Rewards seit dem Staken; die App warnt davor.
- **Staken:** Er sammelt die offenen Gebühren ein, zahlt sie mit dem Rest im Wallet ein und staked die Position.
  Danach verdient sie AERO-Rewards, und die Mindest-Stakezeit beginnt.

Die Einstellung „Erträge“ der Position folgt dem Schalter (staken bzw. nicht staken), so bleibt die Wahl auch beim
nächsten Rebalance. Steht sie auf „wie bisher“, bleibt sie so. Im Modus „Nur beobachten“ zeigt der Bot nur, was er
tun würde. Im Verlauf steht der Wechsel als „Gestakt“ bzw. „Entstakt“.

## Range und APR

In jeder Position zeigt **„APR live“** die APR wie auf aero.xyz: **AERO-Rewards** (gibt es nur gestakt) und
**Gebühren** (gibt es nur ungestakt). Was die Position gerade verdient, ist hervorgehoben, dazu etwa der
Betrag pro Tag. Die Werte werden mit jeder Prüfung neu gelesen und sofort mit ↻.

**Aktualisierung (ab 1.2.4):** Solange die App offen ist, liest sie alle Positionen alle 15 Sekunden neu, auch wenn
der Bot im Hintergrund aus ist, und beim Öffnen der App sofort. Wann zuletzt gelesen wurde, steht auf der Übersicht
und in den Reitern „Aero“ und „DEXe“ („Stand 17:37:05“). Ist der Browser der App offen, wartet sie, bis er wieder zu ist. Im
Hintergrund prüft nur der Bot, im eingestellten Intervall. Bis 1.2.3 las die offene App nur im Intervall des Bots
(Standard 60 Sekunden) bzw. jede Minute.

„Range & APR“ öffnet die Range-Einstellung:

- Vorschläge **±0,5 %, ±1,5 %, ±3,5 %** und deine Start-Range, jeweils mit AERO- und Gebühren-APR. Die
  Tabelle aktualisiert sich alle 20 Sekunden.
- **Eigene Werte** für unten und oben, z. B. −10 % / +10 % oder −2 % / +5 % (Schnellwahl ±0,5 / 1,5 / 3,5 / 10 %).
  Die APR dazu erscheint als Zeile „Eingabe“.
- **Wie beim Start** (Standard): Jeder Rebalance nimmt dieselbe ±-Spanne wie die Position beim Hinzufügen.
  **Manuell:** Ab dem nächsten Rebalance gilt die gewählte Spanne.
  **Automatisch (ab 1.55.0):** Jeder Rebalance nimmt die Breite mit der besten Netto-APR (siehe unten „Welche Breite
  lohnt sich?“).
- **Erträge:** staken (AERO-Rewards), nicht staken (Handelsgebühren) oder automatisch so wie bisher.

Die APR ist eine Schätzung: Sie rechnet mit den Emissionen und Gebühren der letzten 24 Stunden und mit der
Liquidität und den Kursen von jetzt. Sie gilt nur, solange der Preis in der Range bleibt. Je enger die
Range, desto höher die APR, aber desto öfter wird rebalanced, und jeder Rebalance kostet (siehe unten).

**Enge Ranges (unter 1 %, überarbeitet in 1.54.0):** Ein Pool kennt nur Grenzen auf seinem Raster (Aero CL100: etwa
1 % je Schritt, CL200: 2 %, CL50: 0,5 %). Bis 1.53.0 rundete der Bot jede Grenze für sich aufs Raster; bei ±0,5 % auf
CL100 lag der Preis dann manchmal direkt am Rand der neuen Position (z. B. 0,05 % unter der oberen Grenze), die
Position war fast sofort wieder draußen, und das sah aus wie ein falscher Ausgangskurs. Jetzt hält der Bot den Preis
mindestens ein Fünftel eines Schritts von beiden Grenzen fern: Er legt die Schritte um den Preis, und wo ein Schritt
das nicht schafft, nimmt er zwei, mittig um den Preis. Das Protokoll und der Dialog „Position anlegen“ sagen, was das
Raster aus der gewünschten Breite macht („Gewünscht ±0,5 %, das Raster des Pools (100 Ticks ≈ 1 % je Schritt)
ergibt ±1 %“). Spätere Rebalances behalten die gewünschte Breite (bei einer Position aus „Im Bot anlegen“ übernimmt
der Dialog „Neue Position“ sie als manuelle Range). Wandert der Preis zwischen dem eigenen Tausch und dem Anlegen an
den Rand des geplanten Bereichs (fremde Trades, Freigaben, eine langsame Node), legt der Bot den Bereich vor dem
Anlegen neu um den Preis (höchstens zweimal je Rebalance). Direkt nach einer eigenen Transaktion prüfen alle
Leseanfragen, ob die Node den Block schon kennt, sonst fragt die App eine andere: Vorher konnte eine Node, die
einen Block hinterher war, den Kurs von vor dem eigenen Tausch liefern.

**Welche Breite lohnt sich? (ab 1.55.0)** Unter der Tabelle steht die **Netto-APR** jeder Breite: die APR, solange der
Preis in der Range ist, abzüglich dessen, was die Rebalances kosten. Jeder Rebalance schreibt den Verlust gegenüber
Halten fest (Impermanent Loss: Arbitrageure handeln gegen die Position, „loss versus rebalancing“ nach Milionis et
al.), tauscht etwa die Hälfte des Werts (Gebühr des Pools) und zahlt Gas. Wie oft das passiert, hängt an der
Schwankung des Paars: Die App liest sie aus den Stundenkursen der letzten 7 Tage von Hyperliquid (zwei Stablecoins:
2 % im Jahr; ein Token ohne Markt dort: keine Netto-Zeile). Nachgerechnet mit den Stundenkursen von Mai bis Dezember
2026: Um mit ±1,5 % nur gleichzuziehen, braucht ETH etwa 600 % APR, BTC 410 %, SOL 760 %, HYPE 1.370 %; mit ±0,5 %
braucht ETH 1.640 %, mit ±10 % 110 %. Eine Folge: APR und dieser Verlust wachsen beide etwa mit 1/Breite. Verdient ein
Pool mehr, als das Paar schwankt, lohnt eine enge Range bis zu der Breite, ab der die Kosten der vielen Rebalances
überwiegen; verdient er weniger, verliert jede Breite gegenüber Halten, eine breite am wenigsten.
**Automatisch** rechnet das bei jedem Rebalance mit den Zahlen von dann für ±0,5, 1, 1,5, 2,5, 3,5, 5, 10 und 20 % und
nimmt die beste (Protokoll: „Range automatisch: ±2,5 % (netto +40 % im Jahr …)“). Ohne Schwankung oder APR nimmt er die
Breite vom Start. Rechner-Bot: `RANGE_BREITE_PROZENT=auto`. Eine Schätzung: Die Schwankung der letzten Woche ist nicht
die der nächsten.
**Tauschkosten (ab 1.65.0):** Die Rechnung nimmt, was die Tausche der Position bei ihren letzten Rebalances wirklich
gekostet haben, vor dem ersten die Gebühr des Pools + 0,02 %. Seit der Tausch den besten Weg über alle Pools nimmt, ist
das bei großen Paaren viel weniger (gemessen am 22.12.2026 bis 7.500 $: WETH, BTC und BNB gegen Dollar höchstens 0,015 %,
AERO 0,05 bis 0,10 %, VIRTUAL und CAKE bis 0,22 %). In einem 0,3-%-Pool kam „Automatisch“ dadurch bisher oft auf eine zu
breite Range.

**Schneller (ab 1.54.0):** Der Bot rebalanced nach 30 statt 60 Sekunden außerhalb der Range (Positionen mit dem alten
Standard von 60 Sekunden bekommen den neuen einmal, eine selbst gewählte Wartezeit bleibt). Jede Transaktion liest
Gebühren und Nonce gleichzeitig und fragt anfangs alle 0,4 Sekunden nach der Quittung (vorher alle 2 Sekunden).
Das Tageslimit (Standard 6 Rebalances in 24 h) ist bei sehr engen Ranges schnell erreicht; die Meldung sagt dann,
wo es sich höher stellen lässt (Optionen → Bot und Telegram).

## Auto-Compound

In den „Einstellungen“ der Position: **automatisch (nach Gas)** (ab 1.57.0 der Standard), **spätestens alle 24 h**
(oder alle 1 bis 12 h), oder aus.

**Automatisch (nach Gas, ab 1.57.0):** Jeder Compound kostet Gas, jedes Warten kostet die Zinsen auf die Zinsen.
Am meisten bleibt übrig, wenn der Bot compoundet, sobald die offenen Erträge etwa √(2 × Gas × Wert der Position)
erreichen, unabhängig von der APR. Beispiele (ein Jahr nachgerechnet): 10.000 $ auf Ethereum mit 50 % APR und 7 $
Gas: täglich compounden ergibt +32 %, gar nicht +50 %, nach dieser Regel +62 %. 300 $ auf Base mit 100 %: täglich
+157 %, nach der Regel +167 %. Große Positionen auf günstigen Chains compounden so öfter (frühestens alle 4 Stunden,
weil das Staken die Mindest-Stakezeit neu beginnt), kleine auf teuren Chains seltener. Die Karte zeigt „automatisch bei
etwa X $ Erträgen (gerade Y $)“ und ungefähr, wann es so weit ist. Fehlt ein Dollarkurs, compoundet er nach 24 Stunden.
Positionen, die auf dem alten Standard „spätestens alle 24 h“ standen, sind mit 1.57.0 einmal auf „automatisch“
umgestellt; eine andere Stundenzahl oder „aus“ bleibt, wie du sie gewählt hast.

Mit festen Stunden compoundet der Bot von selbst nur, wenn es sich lohnt (Erträge mindestens doppelt so viel wert
wie das Gas). Gibt es für die Tokens keinen Dollarkurs, compoundet er nach Plan. „Jetzt compounden“ macht es sofort, auch bei kleinen
Beträgen. Verlässt der Preis während des Compounds die Range, zahlt der Bot ohne Tausch ein, was passt; der
Rest bleibt im Wallet und fließt in den nächsten Rebalance.
Bei gestakten Positionen wartet er das Ende der Mindest-Stakezeit ab, sonst würden die Rewards verfallen.
In den Einstellungen der Position stehen auch die Wartezeit vor dem Rebalance (in Sekunden) und die Slippage.

## Gewinn und Verlust

Für jede Position und für alle zusammen: **1 Tag, 1 Woche, 1 Monat, 1 Jahr und gesamt**, in Dollar und
Prozent. Gerechnet wird die Wertänderung einschließlich Kursänderung, Gebühren und Rewards, abzüglich Gas.
Beträge unter 1 $ zeigt die App genauer (z. B. „+0,0038 $“ statt „+0,00 $“).

**An jeder Position (ab 1.63.0 offen auf der Karte, vorher zugeklappt):** „Gewinn/Verlust gesamt“ mit Betrag, Prozent
und seit wann, dazu 1 Tag, 1 Woche, 1 Monat und 1 Jahr, sobald die Aufzeichnung so weit zurückreicht. In der Kurzliste
der Übersicht steht er unter dem Wert. Er zählt seit dem ersten Wert der Position in der App und läuft weiter:

- **über jeden Rebalance** und Compound. Auch während ein Vorgang läuft oder auf Gas wartet, bleibt er stehen (mit
  dem letzten Wert davor, abzüglich Gas bis jetzt); vorher verschwand er so lange, auch aus der Summe.
- **nach einem Update oder Neustart.** Er ist sofort da, mit dem letzten bekannten Wert, bis die Position neu gelesen
  ist, auch wenn eine Chain nicht antwortet. Vorher zählte die Summe nur Positionen, die schon wieder gelesen waren.
- **wenn die Position außerhalb dieser App neu aufgestellt wurde**, z. B. vom Bot auf einem zweiten Gerät oder auf der
  Seite des DEX. Hier sieht das wie eine geleerte und eine neue Position aus; die neue führt die alte fort, wenn sie
  zum selben Pool gehört, höchstens 7 Tage später beginnt und höchstens doppelt oder halb so viel wert ist. Bis 20 %
  Unterschied zählen als Ergebnis, mehr gilt als eingezahltes oder herausgenommenes Geld. Dasselbe gilt für eine
  Position, die du aus der App genommen hast und wieder hinzufügst, und für einen Umzug mit dem Pool-Wechsler.
- **auf Solana** (Orca, Raydium, Meteora), ab 1.63.0. Für Positionen, die schon in der App waren, beginnt die
  Aufzeichnung mit dem Update. Erhöhen, Verringern und Abholen zählen als Geld hinein oder heraus, Gebühren und Mieten
  der eigenen Transaktionen als Kosten (die der Tausche über Jupiter nicht).

„Gewinn/Verlust aller Positionen“ auf der Übersicht zählt die Positionen auf Solana mit.

**Berichtigt in 1.68.0: Gewinn und Verlust stimmen mit dem überein, was du wirklich hast.** Geprüft gegen die echten
Programme von Orca, Raydium und Meteora und gegen Uniswap, PancakeSwap und SushiSwap: Nach jedem Schritt ist der angezeigte Betrag
die Änderung von Wallet und Position zusammen, auf wenige Cent.

- **Rebalances auf Solana:** Die Miete der Position kam beim Schließen zurück und zählte als Gewinn, ein Teil der Kosten fehlte.
  Mit mehreren Rebalances konnte ein Plus dastehen, wo es ein Minus war.
- **Anlegen und Erhöhen kosten etwas** (Tausch, Gebühren, ein neues Tick- oder Bin-Array). Die Aufzeichnung beginnt jetzt mit dem, was
  aus der Wallet ging, nicht mit dem, was in der Position ankam. „Woraus es sich ergibt“ nennt es „Kosten beim Einzahlen“.
- **Geändert auf der Seite des DEX** (oder in einer anderen App): Eingezahltes, Herausgenommenes und Abgeholtes erkennt die App und bucht es
  als solches; vorher zählte es als Gewinn oder Verlust. Es steht im Protokoll bzw. im Verlauf der Position.
- **Aufgelöst:** Das Ergebnis endet mit dem, was nach dem letzten Tausch in der Wallet ankam.
- War ein Kurs beim Abholen oder Verringern gerade nicht lesbar, fehlte der Betrag für immer; jetzt zählt der letzte bekannte Kurs.
- **Positionen von vorher** behalten ihre Aufzeichnung: Was falsch gebucht ist, lässt sich nicht nachrechnen. Richtig zählt alles ab dem
  Update, neue Positionen von Anfang an.

**Ohne Netz (ab 1.70.2):** Wird eine Position gerade nicht gelesen, rechnet die Karte mit dem letzten Wert, zieht aber ab, was seitdem herausgenommen wurde (und zählt dazu, was
hineinkam). Vorher erschien eine Entnahme bis zum nächsten Lesen als Gewinn. **Gas ohne Kurs** steht als Menge da („0,0059 ETH (noch ohne Kurs)“, ab 2.0.0 auch in der Summe aller Positionen) und bekommt seinen Dollarwert, sobald es einen
Kurs gibt; vorher blieb es dauerhaft bei 0,00 $. Die Steuer-Übersicht sagt, bei wie vielen Transaktionen der Kurs fehlt.

**Gesamtguthaben (neu in 1.68.0):** Unter dem Gesamtguthaben steht jetzt **Gewinn oder Verlust**, nicht mehr die Änderung des Betrags.
Was du einzahlst oder wegschickst, steht getrennt darunter („Eingezahlt in dieser Zeit: … Das zählt nicht als Gewinn“). Tausche, Bridges
und das Anlegen von Positionen zählen nur mit dem, was sie kosteten. Was gerade nicht lesbar ist (eine Chain, eine Position), behält seinen
letzten Wert, statt wie ein Verlust auszusehen, und eine neue Chain setzt die Aufzeichnung nicht mehr zurück. Ist die Kurve jünger als der
gewählte Zeitraum, steht dabei, seit wann sie zählt. Die alte Kurve mischte Einzahlungen und Gewinn, sie beginnt deshalb einmal neu. Chains
mit Guthaben liest die App nach einem Neustart von selbst wieder. **Prozent (ab 1.70.1):** bezogen auf das Geld, das im Zeitraum im Schnitt drin war, mindestens aber auf das,
was jetzt drin ist. Vorher stand nach einer großen Einzahlung ein viel zu hoher Wert da (100 $ Gewinn auf eben eingezahlte 10.000 $ als „+19 %“ statt 1 %).

**Beendete Positionen (ab 1.2.4):** Verlässt eine Position die App (auf aero.xyz geschlossen, geleert, an eine
andere Wallet geschickt oder mit „Entfernen“ herausgenommen), bleibt ihr Ergebnis erhalten: Auf der Seite „Verlauf“
steht sie unter „Beendete Positionen“ mit Gewinn/Verlust vom ersten bis zum letzten gelesenen Wert, ihre
Rebalances bleiben im Verlauf. In „Gewinn/Verlust aller Positionen“ zählt sie in jedem Zeitraum mit, in den
ihre Laufzeit fällt. Die Prozentangabe der Summe bezieht sich auf das Geld, das im Zeitraum in den Positionen
steckte: Geld, das aus einer beendeten in eine neue Position gewandert ist, zählt dabei einmal, nicht doppelt.
Mit „Löschen“ nimmst du eine beendete Position aus Liste und Summe. Bis 1.2.3 löschte die App mit einer Position
auch ihre Aufzeichnung; was damals entfernt wurde, lässt sich aus der App heraus nicht wiederherstellen.
Die Seite „Verlauf“ (die Uhr oben auf der Übersicht) listet alle Rebalances und Compounds, darunter das Protokoll mit jedem Schritt. Bei
jeder Position gibt es zusätzlich ihren eigenen „Verlauf“.

**Was die Position verdient (ab 1.64.0):** Der Gewinn/Verlust enthält den Kurs der Token. Darunter stehen deshalb zwei
Zeilen ohne ihn:

- **Verdient:** Gebühren und Rewards seit Beginn der Aufzeichnung, mit dem Wert zu der Zeit, als sie entstanden, und
  aufs Jahr gerechnet.
- **Gegen nur halten:** wie viel mehr oder weniger du hast, als wenn die Token vom Anfang einfach im Wallet geblieben
  wären. Steht hier dauerhaft ein Minus, lohnt sich die Position nicht, auch wenn der Gewinn insgesamt grün ist.

„Woraus es sich ergibt“ zeigt die Teile: Gebühren, Rewards, Gas, Tauschkosten beim Rebalance, Range (was das
Verkaufen in steigende und Kaufen in fallende Kurse kostet), ab 1.68.0 die Kosten beim Einzahlen und die Kursänderung der Token. Auf der Übersicht steht die
Summe aller Positionen. Aufgezeichnet wird ab dem Update; was vorher war, lässt sich nicht nachrechnen.

**Prozent am ersten Tag (behoben in 1.64.0):** Solange erst ein Teil des Tages aufgezeichnet war, bezog sich die
Prozentzahl der Summe nur auf einen Bruchteil des Geldes und war viel zu hoch.

## Alle Positionen auflösen (ab 1.64.0)

Der Knopf „Alle Positionen auflösen“ holt jede Position auf jeder Chain ins Wallet, nach einer Bestätigung mit
Fingerabdruck/PIN, wahlweise alles in Dollar getauscht oder die Token, wie sie kommen. Er ist für den Fall gedacht, dass du schnell raus willst.
Er wirkt nur auf Liquiditätspositionen; der Not-Aus im Reiter „Bots“ hält nur die Bots an.

## Grenzen

- Die Android-App läuft ab Android 8. Auf dem iPhone lässt Apple keine App dauerhaft im Hintergrund laufen und
  selbst Transaktionen senden. Für iPhone und iPad gibt es die Web-App (siehe [iPhone und iPad](iphone-und-ipad.md)), die nur prüft,
  solange sie offen ist; dauerhaft im Hintergrund geht es dort nur mit dem Bot auf einem Rechner.
- Im Tiefschlaf (Doze) entscheidet Android, wann Apps aufwachen. Mit „Akku-Optimierung aus“ und „Genaue
  Weckzeiten“ klappt es meist im Intervall, im ungünstigsten Fall alle 10 bis 15 Minuten. Mit „Handy wach
  halten“ sofort.
- Ist das Handy aus oder ohne Netz, passiert nichts (der Wächter kann dich dann warnen, siehe „Tagesbericht und
  Wächter“). Wer es völlig ausfallsicher braucht, nimmt den Bot auf
  einem Server.
- Der Browser der App braucht eine aktuelle „Android System WebView“ (über den Play Store). Ist sie zu alt,
  sagt die App das beim Öffnen.
- Signaturen für Sammel-Aufrufe (`wallet_sendCalls`, „Smart Account“) und Signaturen ohne lesbaren Inhalt
  (`eth_sign`) lehnt die App ab. Will aero.xyz so etwas, zeigt die Seite einen Fehler, und es wird nichts
  gesendet.

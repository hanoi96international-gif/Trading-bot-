# Wallet, Konten, Bridge, HyperCore, Sicherheit

[Zurück zur Übersicht](../README.md)

## Wallet: Guthaben, Empfangen, Senden, Tauschen (ab 1.4.0)

Oben auf der Übersicht steht die **Wallet** wie in einer Wallet-App:

- **Guthaben** in Dollar: ETH (bzw. das Gas-Token der Chain), WETH, die bekannten Stablecoins und die Token deiner
  Positionen, auf Base und allen Chains mit Positionen. „Alle Chains lesen“ schaut einmal auf allen Chains der App
  nach. Die Dollarwerte kommen aus den Pools der Chain (Aero, auf anderen Chains Uniswap und PancakeSwap); ohne
  Preis steht „–“. Ab 1.8.0 zählt das **Gesamtguthaben** auch die Positionen mit: darunter steht die Aufteilung
  Wallet / Positionen / davon gestakt; die Positionen selbst stehen ab 1.52.0 nur noch in der Karte „Positionen“
  darunter (mit Wert, Token-Mengen, APR und offenen Erträgen; vorher zusätzlich als Liste „In Positionen“ in der
  Wallet-Karte, also doppelt). So sieht man auch, was gestakt im Gauge liegt.
- **Empfangen:** Adresse als **QR-Code** und in Vierergruppen zum Vergleichen, „Adresse kopieren“. Dieselbe Adresse
  gilt auf allen EVM-Chains.
- **Senden:** Token und Chain wählen, Empfänger und Betrag eintragen („Max“ lässt beim Gas-Token das Gas übrig),
  „Weiter“. Die App prüft vorher: gültige Adresse mit Prüfsumme, nicht die Null-Adresse, nicht die eigene, nicht die
  Adresse des Tokens selbst (dorthin gesendete Token wären verloren), genug Guthaben und Gas. Ein Vertrag als
  Empfänger (Börse, Smart-Wallet) bekommt einen Hinweis. Danach kommt eine Zusammenfassung mit dem höchsten Gas, und
  erst nach **„Jetzt senden“** und Fingerabdruck/PIN wird signiert. Im Verlauf steht jede Überweisung mit Hash.
- **Neu in 2.4.0: Das erste Angebot kommt schneller**, auf Base und Ethereum nach etwa einer halben Sekunde statt nach 1 bis 5: Sobald beide Token gewählt sind, liest die App die Pools schon, während du den Betrag tippst.
- **Tauschen** (ab 1.7.0, ab 1.14.0 im Reiter „Swap“ wie bei KyberSwap): Oben „Du zahlst“ mit Betrag, Token und
  Chain (antippen wählt einen anderen Token der Wallet), Guthaben und „Max“, darunter „Du bekommst“ mit dem
  Ziel-Token. **Ab 1.17.0** öffnet ein Tippen darauf die **Token-Auswahl mit Suche**: zuerst die Token deiner Wallet,
  dann die bekannten Token der Chain nach Art (Stablecoins, Krypto, Aktien, ETFs und Fonds, Edelmetalle, Rohstoffe)
  mit Logo und Liquidität; die Suche findet Symbol, Name, Emittent oder Adresse. Die Liste umfasst die 500 größten
  Coins, Dollar- und Euro-Stablecoins und die Aktien-, ETF- und Gold-Token der Emittenten, jeweils nur an der
  Adresse, die CoinGecko für sie nennt (Token gleichen Namens an anderen Adressen sind Fälschungen), und nur mit
  Liquidität an DEXen. Auf der Robinhood Chain sind das z. B. NVDA, AAPL, HOOD, TSLA, META, GOOGL, AMZN, MSFT, SPY und
  QQQ. **Ab 1.61.0** ist die Liste neu (22.12.2026, 882 statt 727 Token): WETH, WBTC, cbBTC, wstETH und gebrückte
  Stablecoins stehen jetzt selbst darin, und HyperEVM ist dabei. Eine eigene Adresse geht weiter über die Suche. Gekaufte Token zeigt die Wallet danach im Guthaben. Schon beim Tippen fragt die App den Kurs ab und zeigt, was
  herauskommt (ab 1.15.1 auch in Dollar, dahinter der Unterschied zum Einsatz in Prozent: Poolgebühr und
  Preiswirkung), was mindestens herauskommt (auch in Dollar), den Kurs, das geschätzte Gas, den besten Weg und alle
  verglichenen Wege mit ihrem Gas (**ab 2.3.3** zum Antippen, siehe unten). Von selbst nimmt sie den Weg, der **nach Abzug des Gases** am meisten bringt; bringt ein
  anderer Weg vor Gas etwas mehr, sagt eine Zeile darunter, warum er trotzdem nicht gewählt ist (sein Gas kostet mehr,
  als er mehr bringt). Die Dollarwerte kommen aus den Kursen der Wallet. Der runde Knopf dazwischen dreht die Richtung
  um. „Tauschen“ zeigt dann die Zusammenfassung zum Bestätigen. Unter dem Formular stehen die
  letzten Tausche. Wie bisher wählst du die höchste Slippage. Die App fragt bei Aero, Uniswap V3 und V4, PancakeSwap V3 und SushiSwap V3 den direkten Pool des Paares
  mit dem besten Kurs ab und, ab 1.8.0, gleichzeitig **KyberSwap**: Der Aggregator sucht den besten Weg über alle
  DEXe der Chain (auch über mehrere Pools, auch Uniswap V4, Curve usw.). Genommen wird, was mehr bringt. Die App
  zeigt, was du etwa und mindestens bekommst, auf welchem Weg und das höchste Gas; bei deutlich weniger Wert als
  eingesetzt kommt eine Warnung. Den Auftrag von KyberSwap prüft die App vor dem Signieren selbst: Router von
  KyberSwap, richtige Token und Betrag, diese Wallet als Empfänger, keine Gebühr an Dritte, Mindestbetrag nicht
  kleiner als angezeigt. Freigegeben wird nur der getauschte Betrag. Gibt der Tausch weniger als das Minimum,
  bricht die Chain ihn ab. KyberSwap gibt es auf Ethereum, OP Mainnet, BNB Chain, Unichain, Polygon, Base, Arbitrum
  und Avalanche, **ab 2.3.2** auch auf Robinhood Chain, HyperEVM, Ink und Arc (**Velora** auf denselben Chains außer Ink
  und Arc); sonst und ohne Antwort tauscht die App direkt im Pool. **Ab 1.17.0** tauscht sie, wo es keinen
  Aggregator gibt oder er noch neu ist (Robinhood Chain), auch in **zwei Schritten** über WETH oder einen Stablecoin, z. B. ETH → USDG →
  NVDA, jeweils im besten Pool von Aero, Uniswap V3 oder V4. Das sind zwei Transaktionen. Der zweite Schritt geht
  nur raus, wenn er das bestätigte Minimum noch bringt; sonst bleibt der Zwischen-Token im Wallet, und die App sagt
  es. **Ab 2.3.2** prüft die App auch einen Tausch, dessen Dollarkurs sie nicht kennt: Sie rechnet ihn zusätzlich mit einem
  Hundertstel des Betrags. Bekäme der kleine Betrag einen deutlich besseren Kurs, warnt sie (für so viel ist zu wenig
  Liquidität da). Dass sie den Kurs nicht kennt, steht dann ebenfalls dabei: Vergleich ihn vorher auf einer anderen Seite.
  Ist ein Hundertstel zu klein für ein Angebot, nimmt sie ab 2.3.3 ein Zehntel.
- **Logos** (ab 1.7.1): Token (ETH, USDC, USDT, DAI, EURC, cbBTC, WBTC, AERO, CAKE, UNI, OP, ARB, XRP und weitere),
  Chains (Base, Ethereum, Arbitrum, OP Mainnet, Ink, Robinhood Chain, Arc und die übrigen Chains des Pool-Finders) und
  DEXe (Aero, Uniswap, PancakeSwap …) stehen in der Wallet (mit kleinem Chain-Logo am Token), bei den Positionen, im
  Pool-Finder, in der Bridge und unter „DEXe“. Rund 400 Logos sind in der App enthalten. Ab 1.8.0 holt die App
  fehlende Logos nach der **Adresse des Tokens** (so auch für Token wie „O“) bzw. für Chains und Protokolle bei
  DefiLlama (llamao.fi), SmolDapp/Trust Wallet (GitHub), CoinGecko und Relay und speichert sie auf dem Handy. Ein
  Token ohne Logo bekommt ein Zeichen (Ξ, $, ₮, ◈, €, ₿) oder seinen Anfangsbuchstaben.
- **Letzte Transaktionen** (ab 1.7.0): Überweisungen, Tausche, Bridges und neue Positionen aus der App mit Status;
  antippen öffnet den Block-Explorer. Sie liegen nur auf dem Handy (höchstens 50).

## Tauschen: den Weg selbst wählen, und warum ein Tausch scheitert (ab 2.3.3)

- **Alle Wege stehen zur Auswahl.** Unter dem Betrag steht „Weg wählen“ mit bis zu fünf direkten Pools, Wegen über einen Zwischen-Token,
  KyberSwap und Velora. Der beste ist wie bisher vorgewählt und trägt „bester Weg“. Tippst du einen anderen an, rechnet das ganze Formular mit
  ihm weiter. In jeder Zeile steht, was ankommt, wie viel das weniger ist als beim besten Weg (in Dollar und Prozent, nach Gas) und was das
  Gas kostet. Deine Wahl bleibt, wenn du den Betrag änderst; mit einem anderen Token fängt sie neu an.
- **„Geprobt“** heißt: Die App hat den Tausch mit deiner Wallet an der Chain durchgespielt, ohne etwas zu senden und ohne Kosten. Der Betrag ist
  also der, der wirklich ankommt, auch bei Pools mit Hook und bei Token, die bei jeder Überweisung einen Teil einbehalten. Bei zwei bekannten
  Token über KyberSwap oder Velora steht das Wort nicht da: Dort rechnen deren Angebote genau genug, geprobt wird erst vor dem Senden.
- **Wege, die nicht gehen,** stehen zugeklappt darunter, mit dem Grund („der Hook des Pools lehnt ab“, „kein Weg“, „antwortet gerade nicht“).
- **Pools mit Hook:** Was ein Tausch dort kostet, steht in der Zeile. Über 3 % ist es gelb, und die App nimmt so einen Weg nie von selbst; von Hand
  geht er, zum Beispiel um einen solchen Token wieder loszuwerden. Bisher zeigte die App dort gar keinen Weg. Ebenso neu: Pools, deren Hook nur
  die Preisabfrage ablehnt, und Token mit Steuer in Pools von Uniswap V4. Die Bots bleiben bei ihren Grenzen.
- **Vor jedem Senden probt die App noch einmal,** auch vor der Freigabe. Ginge der Tausch schief, sendet sie nichts und bezahlt nichts. Dann öffnet sich
  „Der Tausch ging nicht“ mit dem Grund und den übrigen Wegen, der nächstbeste ist vorgewählt. Vorher kostete ein solcher Versuch oft schon das
  Gas der Freigabe.
- **Lässt sich der Token wieder verkaufen?** Bei Token, die keine Liste der App kennt, spielt sie auch den Rückweg durch. Geht er nicht, oder
  brächte er weniger als die Hälfte zurück, steht das groß da, und die App nimmt keinen Weg von selbst: Das ist sehr wahrscheinlich eine Falle.
- **Schneller:** Ein Angebot auf Base steht nach etwa 1,5 Sekunden da, vorher waren es 5 bis 7. Nur das erste nach dem Öffnen der App dauert noch einige Sekunden.
- **Dieselbe Auswahl** hast du bei „Mit einem anderen Token bezahlen“ und auf [Solana](solana.md). Auf HyperCore gibt es nur einen Weg
  (das Orderbuch) und bei der Bridge nur Relay.

## Mehrere Konten, neue Wallet, Adressbuch, Scanner (ab 2.0.0)

**Neue Wallet anlegen.** Beim Einrichten geht jetzt auch „Neue Wallet anlegen“: Die App würfelt zwölf Wörter aus, du schreibst sie auf, und sie fragt drei davon ab. Erst dann
speichert sie etwas. Daraus entstehen dieselben Konten wie in MetaMask und Phantom. Nur bei einer hier angelegten Wallet merkt sich die App die Wörter (verschlüsselt wie den Schlüssel),
damit du sie noch einmal ansehen und weitere Konten daraus anlegen kannst. Von einer eingegebenen Seed-Phrase speichert sie weiter nur den Schlüssel des gewählten Kontos.

**Mehrere Konten.** Oben rechts steht das gewählte Konto, ein Tippen zeigt alle. „Konto hinzufügen“ legt ein neues aus deinen zwölf Wörtern an oder nimmt eins mit seinem privaten Schlüssel.
- Das **Bot-Konto** bleibt, wie es ist: Alle Bots, Positionen, Solana und HyperCore gehören zu ihm.
- **Weitere Konten** sind reine Wallet-Konten auf den EVM-Chains: Guthaben, Empfangen, Senden, Tauschen, Browser, eigener Verlauf. Kein Bot fasst sie an. Bridge und Solana gehen nur vom
  Bot-Konto aus, der Reiter „Swap“ sagt das dort. Tabelle und Steuer-Übersicht zählen nur das Bot-Konto.
- Fehlt der Kurs eines Tokens, steht unter dem Guthaben, was nicht in der Summe ist; ohne jeden Kurs steht „–“ statt 0,00 $.
- Der Stift neben einem Konto öffnet Name, Schlüssel und „Aus der App entfernen“ (mit Warnung, wenn Geld darauf liegt oder das Guthaben noch nicht gelesen ist). Schlüssel und Wörter zeigt die App nur nach Fingerabdruck oder PIN, ohne Screenshots, und ein kopierter
  Schlüssel verschwindet nach einer Minute aus der Zwischenablage (Android).

**Senden** nimmt jetzt auch Namen: `alice.eth` (ENS) und `alice.base.eth` (Basenames). Du siehst vor dem Senden immer die volle Adresse. Unter dem Feld stehen deine eigenen Konten, deine Kontakte
und die letzten Empfänger zum Antippen. Die App sagt, ob sie eine Adresse kennt. **Rot** warnt sie vor Doppelgängern: Betrüger schicken Kleinstbeträge von einer Adresse, die vorne und
hinten gleich aussieht wie eine, die du benutzt, und hoffen, dass du sie aus dem Verlauf kopierst. Kontakte stehen unter Optionen → „Adressbuch“.
- **ETH senden auf Arbitrum und der Robinhood Chain** ging bisher nicht immer: Die App rechnete fest mit 21.000 Gas, diese Chains brauchen mehr (Robinhood Chain 22.703, gemessen am 24.12.2026).
- **Beträge** liest die App überall gleich: „0,5“ und „0.5“ sind ein halber, „1.234,5“ und „1,234.5“ dasselbe. Bei **„1.000“** fragt sie nach, weil es hier tausend und auf Englisch eins heißt. Das gilt für
  Senden, Tauschen, Anlegen, Bridge, Vaults, HyperCore und Solana.
- Dieselbe Prüfung des Empfängers gibt es beim **Senden auf Solana** und bei der **Bridge** an eine andere Adresse.
- **Bricht das Netz beim Senden ab** (ab 2.0.1), meldet die App keinen Fehlschlag, solange sie es nicht weiß: Sie fragt die Chain nach genau dieser Transaktion und schickt höchstens dieselbe noch einmal (sie
  kann nur einmal in einen Block kommen). Steht da „vielleicht trotzdem unterwegs“, bitte nicht noch einmal senden: Der Verlauf zeigt, was daraus wird, auch wenn die App inzwischen geschlossen war. Das gilt für
  Überweisungen, Tausche, Bridges, Vaults, neue Positionen und die Bots. Ging sie nie hinaus, steht das nach einer halben Stunde da.
- Wartet eine Überweisung auf ihren Block, stehen im Verlauf **„Beschleunigen“** (noch einmal mit höheren Gebühren) und **„Stoppen“** (ein leerer Auftrag nimmt ihren Platz ein, wenn er schneller ist).
  War die App dazwischen zu, sieht sie beim nächsten Öffnen nach, was daraus geworden ist.

**Scannen.** Der Knopf „Scannen“ auf der Übersicht liest QR-Codes: Adressen, Zahlungslinks (`ethereum:`, `solana:`) und WalletConnect. Dieselben Links öffnet die App auch aus anderen Apps und über
„Teilen“. Ein Code füllt nur das Formular aus, gesendet wird nie von selbst. Verlangt ein Link etwas anderes als eine Überweisung (zum Beispiel eine Freigabe), lehnt die App ihn ab. Langes Drücken
auf das App-Symbol zeigt Senden, Empfangen, Scannen und Tauschen.

**Token-Seite.** Ein Tippen auf einen Token zeigt Menge, Wert und Kurs mit Verlauf über Tag, Woche, Monat und Jahr (Hyperliquid, sonst der größte Pool bei GeckoTerminal), dazu Senden, Verkaufen und
Kaufen. Steht der Token auf keiner Liste, prüft GoPlus seinen Vertrag. „Ausblenden“ nimmt ihn aus der Liste, „Token hinzufügen“ holt einen fehlenden über seine Adresse dazu. Token aus
einem Tausch bleiben jetzt auch nach einem Neustart in der Wallet; vorher vergaß die App sie, wenn sie auf keiner Liste standen.

**Eigener Wallet-Browser (Android).** Alle Seiten der DEXe, Pools, Vaults und Explorer öffnen jetzt im Browser der App, und du kannst dort jede andere `https`-Seite aufrufen. Der Seitenkern ist der
von Android (WebView, Chromium), alles darum herum ist für die Wallet gebaut:
- **Betrugsliste:** Vor jedem Laden vergleicht die App die Adresse auf dem Handy mit rund 480.000 bekannten Betrugsseiten (Listen von MetaMask und ScamSniffer, von GitHub geholt: im WLAN täglich, mobil alle vier Tage, je 3,6 MB).
  Niemand erfährt, was du öffnest. Eine gelistete Seite bleibt zu. Neue Fälschungen können noch fehlen: Es ist keine Garantie.
  Ist die Liste noch gar nicht da (App ohne Internet gestartet), wartet eine fremde Seite, bis sie geladen ist. Die DEX-Seiten öffnen immer.
- **Schutz für Seed-Phrase und Schlüssel:** Fügst du sie auf einer Seite ein, kommt dort nichts an. Tippst du sie, leert der Browser das Feld nach dem sechsten Wort, auch bei zwölf einzelnen
  Feldern. Deinen eigenen Schlüssel erkennt er genau, eine Transaktionsnummer hält er nicht dafür.
  Das hält die üblichen Fälschungen auf, ersetzt aber keine Vorsicht: Gib deine Wörter nie auf einer Seite ein.
- **Wallet nur, wo du willst:** Die DEX-Seiten haben sie immer. Jede andere Seite öffnet ohne Wallet; „Wallet erlauben“ gibt sie ihr, und bei nachgemachten Namen warnt die App. Es gilt das Konto,
  das oben gewählt ist. Unter Optionen → „Wallet-Browser“ nimmst du sie wieder weg.
- **Keine Spuren:** Beim Schließen verschwinden Cookies, Speicher und Verlauf aller Seiten (abschaltbar). Gemerkte Seiten liegen verschlüsselt auf dem Handy.
- **Zu für Seiten:** unverschlüsselte Verbindungen, falsche Zertifikate, Tracker, Kamera, Mikrofon, Standort, Dateien, Downloads und andere Apps. Ein Tippen auf das Schild zeigt, was gesperrt wurde.
- **Keine Suche:** Gefälschte Seiten kaufen sich in Suchmaschinen die ersten Plätze. Du gibst die genaue Adresse ein.

**Browser ab 2.2.0:**
- **Seite offen lassen:** Der Pfeil nach unten (oder die Zurück-Taste auf der ersten Seite) bringt dich zur App, die Seite bleibt offen. Unten in der App liegt dann eine Leiste mit der Seite: antippen führt zurück,
  ✕ schließt den Browser. Fragt eine Seite inzwischen nach einer Unterschrift, steht das in der Leiste; gezeigt wird die Frage erst, wenn du die Seite wieder öffnest. Vorher schloss „Zurück“ den Browser und löschte alles.
- **Tabs:** Der Knopf mit der Zahl zeigt alle offenen Seiten (bis zu 20). Links, die eine Seite in einem neuen Fenster öffnet, bekommen einen eigenen Tab. Jeder Tab hat seine eigene Chain. Wach bleiben die letzten
  vier, ältere lädt die App beim Öffnen neu.
- **Mehr** (⋮): auf der Seite suchen, Schriftgröße (70 bis 200 %, für alle Seiten), Desktop-Ansicht, Schutz der Seite, Adresse kopieren, alles löschen. Am Seitenanfang nach unten ziehen lädt neu.
- Gelöscht wird weiter beim **Schließen** (abschaltbar), nicht beim Wechsel zur App.

**Vor jeder Bestätigung** spielt die Chain die Transaktion durch, ohne sie zu senden. Der Dialog zeigt „Du gibst …“ und „Du bekommst …“ in Dollar und Rechte, die neu dazukämen. Das geht auf Base,
Ethereum, BNB Chain, Robinhood Chain und Ink; auf X Layer, HyperEVM und Avalanche kann es der Knoten nicht, dann steht das da. Soll eine Seite einen **Verkaufs- oder Tauschauftrag** unterschrieben
bekommen, zeigt die App, was du gibst und bekommst, und warnt, wenn du nichts bekämst oder der Erlös an jemand anderen ginge. Über Fragen der Wallet kann ab Android 12 keine andere App ihr Fenster legen.
- **Token ohne Kurs** stehen dort mit ihrer Adresse: Jeder kann einen Token „USDC“ nennen. Hat nichts, was du bekommst, einen Kurs, warnt die App.
- **Position freigeben:** Nur beim echten Staking-Vertrag ihres Pools steht „zum Staken“. Jeder andere Vertrag bekommt „ACHTUNG“, denn er dürfte die Position an sich nehmen.
- **Getarnte Unterschriften** (eine Freigabe, die sich „Login“ nennt) unterschreibt die App nicht.
- **Solana:** Gibst du etwas her und bekommst nichts zurück, warnt die App, außer bei den bekannten DEXen. Ebenso, wenn eine Unterschrift nicht verfällt oder die Probe scheitert.
- Ist die App gesperrt, lehnt sie Fragen von Seiten ab, statt sie über dem Sperrbildschirm zu zeigen.

Auf **iPhone und iPad** gibt es keinen eigenen Browser: Apple lässt das einer Web-App nicht zu. Dort öffnen die Seiten in Safari und du verbindest sie mit WalletConnect.

**Geldeingang.** Kommt Geld an, ohne dass du etwas getan hast, meldet die App es und trägt es in den Verlauf ein: bei offener App alle 2 Minuten, mit laufendem Bot auch im Hintergrund alle
10 Minuten. Token ohne Kurs meldet sie nicht, das sind meist Betrugsversuche. Abschaltbar unter Optionen → „Tagesbericht, Geldeingang, Wächter“.

**Bedienung.** Fenster lassen sich nach unten wegziehen, die Übersicht und die Positionen lädt man durch Ziehen neu, Meldungen stehen bei offenem Fenster oben, und Auswahl und Bestätigung sind
am Handy zu spüren (richtet sich nach der Einstellung des Handys).

## NFTs: ansehen und senden (ab 2.2.0)

Unter den Token steht **„NFTs“**. Die Seite zeigt, was dem Konto auf den Chains der App gehört (welche fehlen, steht dabei), im Bot-Konto auch auf Solana.

- **Finden:** Auf den EVM-Chains nennt der Explorer Routescan, was je ankam, und die Chain bestätigt, was noch da ist. Routescan erfährt dabei deine Adresse. Chains, die er nicht kennt (etwa Robinhood Chain), nennt die Seite;
  dort trägst du ein NFT mit Vertrag und Nummer von Hand ein. Auf Solana liest die App die Liste vom Knoten.
- **Bilder** kommen nur über zwei bekannte Gateways (IPFS, Arweave) oder direkt von der Chain und werden auf dem Handy verkleinert. Liegt ein Bild auf dem Server eines Fremden, fragt die App dort nicht an: Er
  sähe, dass du es besitzt. Dann steht „Bild auf fremder Seite“ da, und du öffnest es bei Bedarf selbst.
- **Verdächtig:** NFTs, die zu einer Webseite locken („claim“, „reward“, Adressen im Namen), liegen eingeklappt für sich, ohne Bild. Nie den Links darin folgen.
- **Senden:** NFT antippen, „Senden“. Vor der Unterschrift stehen Empfänger, Netzwerk und das höchste Gas da. Die App prüft an der Chain, dass es dir gehört und dass ein Vertrag als Empfänger NFTs annimmt.
  Auf Solana gehen gewöhnliche, programmierbare, Core- und komprimierte NFTs; braucht der Empfänger ein Token-Konto, zahlst du dessen Miete, und auch das steht vorher da.
- **Positionen sind geschützt:** Das NFT einer Liquiditätsposition ist die Position. Es lässt sich hier ansehen, aber nicht senden.
- Verkaufen und kaufen geht nicht in der App, nur auf den Marktplätzen im Wallet-Browser. In der Steuer-Übersicht zählen NFTs nicht mit.

## Beträge in Euro (ab 2.2.0)

Optionen → **„Beträge in: Dollar | Euro“** stellt die Anzeige der ganzen App um. Der Kurs kommt vom Euro-Token EURC und steht darunter. Auch frühere Beträge rechnet die App mit dem heutigen Kurs um. In Dollar bleiben
die Bots mit ihren Grenzen und die Filter der Pools; die Steuer-Übersicht nimmt weiter den Kurs vom Tag der Transaktion.

## Rewards bei Merkl: anzeigen und abholen (ab 1.59.0)

Viele Pools und Vaults zahlen zusätzliche Rewards über **[Merkl](https://merkl.xyz)**, zum Beispiel Uniswap V4 auf der
Robinhood Chain, PancakeSwap, SushiSwap, HyperSwap oder Vaults von Morpho. Diese Rewards kommen nicht von selbst: Sie
liegen am Vertrag von Merkl, bis man sie abholt. Bis 1.58.0 tat das nur der Ernte-Bot, und wer keinen hatte, erfuhr
nichts davon.

- **Karte „Rewards bei Merkl“** auf der Übersicht, sobald etwas offen ist: Summe in Dollar, je Chain die Token und
  der Knopf **„Abholen“**. Dazu, was verdient, aber von Merkl noch nicht freigegeben ist. Die App fragt Merkl beim
  Öffnen für alle ihre Chains auf einmal (höchstens alle 30 Minuten).
- **Abholen** ist eine Transaktion je Chain. Vorher liest die App am Vertrag, was wirklich noch offen ist, simuliert
  das Abholen und nennt das Gas. Kostet es mindestens die Hälfte der Rewards, sagt sie das. Ein Token, der sich gerade
  nicht übertragen lässt, bleibt liegen und hält die anderen nicht auf.
- **„Auszahlen als“**: wie sie kommen, oder danach über den besten Weg in den Gas-Coin, einen Stablecoin oder einen
  Token des Wallets getauscht.
- Während eines Rebalance auf derselben Chain wartet das Abholen (die Token der Position liegen dann im Wallet).
- **Von selbst:** der Link „Ernte-Bot anlegen“ öffnet das Formular mit den Chains, auf denen etwas liegt.
- **An der Position** steht, wenn ihr Pool gerade eine Kampagne hat: „Merkl zahlt hier zusätzlich etwa … APR in …
  (bis …)“. Diese APR ist der Durchschnitt aller Positionen im Pool und zählt nicht in „APR live“.

**Behoben für den Ernte-Bot:** Merkl zahlt manche Rewards über eine Hülle aus (z. B. USDe auf Base): Genannt wird die
Adresse der Hülle, ins Wallet kommt der echte Token. Der Bot holte sie ab, fand danach aber nichts zum Tauschen, und
sie blieben im Wallet liegen. Jetzt zählt, was laut Beleg der Transaktion wirklich ankam.

Geprüft am 22.12.2026 auf Kopien von Base und der Robinhood Chain mit Merkls echtem Vertrag, echten Beweisen und je
drei Wallets mit offenen Rewards: Es kam genau an, was die App anzeigt.

## Bridge (Reiter „Swap“ → „Bridge“, ab 1.8.0)

Token von einer Chain auf eine andere bringen (z. B. USDC von Base nach Arbitrum, ETH von Base nach BNB Chain als
BNB), über **[Relay](https://relay.link)**. Relay kennt rund 50 EVM-Chains; die Chains der App stehen oben in der
Auswahl.

- **So geht's:** „Von“ Chain und Token (die Token der Wallet stehen oben, dazu die bekannten der Chain), „Nach“ Chain
  und Token (mit Suche nach Name oder Adresse), Betrag („Max“ lässt Gas übrig), unter „Empfänger und Slippage“
  wahlweise eine andere Adresse und die höchste Slippage. **„Angebot holen“** fragt Relay: Was etwa und mindestens
  ankommt, Dauer, Gebühren (aufgeklappt einzeln) und die Transaktionen (Freigabe, Einzahlung). Nach **„Jetzt
  senden“** und Fingerabdruck/PIN sendet die App sie (ist das Angebot älter als 45 Sekunden, holt sie vorher ein neues
  und fragt noch einmal, wenn es schlechter ist). Danach steht der Auftrag unter „Unterwegs“, bis Relay „Angekommen“
  meldet; im Verlauf steht jede Bridge mit Status.
- **Solana (ab 1.21.0):** Solana steht in der Auswahl gleich nach den Chains der App, in beide Richtungen. Nach Solana
  geht das Geld an die Solana-Wallet der App (oder an eine andere Solana-Adresse als Empfänger); von Solana sendet die
  App mit ihrer Solana-Wallet und lässt 0,01 SOL für Gebühren und neue Konten übrig. Die Transaktion von Relay auf
  Solana prüft und simuliert die App wie einen Tausch (siehe [Solana](solana.md)).
- **Wohin das Geld geht (ab 1.22.0):** Solana hat eine eigene Adresse; die der EVM-Wallet (0x…) gilt auf allen
  EVM-Chains. Nach Solana sendet die App von der EVM-Adresse an Relay und nennt als Empfänger die Solana-Adresse der
  App, Relay zahlt dort aus; zurück sendet sie mit dem Solana-Schlüssel an die EVM-Adresse. Unter dem Formular steht
  das Ziel („Geht an deine Solana-Wallet … (Solana hat eine eigene Adresse)“ bzw. „Geht an deine Wallet 0x…“), eine
  andere Adresse unter „Empfänger und Slippage“ steht gelb da, und die Bestätigung nennt die ganze Adresse.
- **Geprüft vor dem Signieren:** Token, Chains, Betrag und Empfänger wie eingegeben; nur Transaktionen von dieser
  Wallet auf der Start-Chain; eine Freigabe nur für den Token, höchstens für den Betrag und nur für den Vertrag, an
  den die Einzahlung geht; nicht mehr ETH als eingegeben. Signaturen ohne Transaktion lehnt die App ab.
- **Schlüssel:** Ohne Schlüssel nutzt die App die freie Schnittstelle von Relay (`/quote/v2`). Relay stellt sie
  im Februar 2027 ab; dann braucht es einen eigenen, kostenlosen API-Schlüssel (bei
  [dashboard.relay.link](https://dashboard.relay.link): Apps → deine App → „API keys“ → Kopier-Symbol), den du unter
  **Optionen → Bridge (Relay)** einträgst. Er bleibt auf dem Handy. **Ab 1.11.0** erinnert der Reiter
  „Bridge“ daran, solange kein Schlüssel eingetragen ist: gedrosselt seit dem 11. Dezember 2026 (angekündigt war der
  9. Januar 2027; nach wenigen Angeboten antwortet Relay „zu viele Anfragen“), ab dem 23. Februar 2027 ohne Schlüssel
  keine Angebote mehr. „Schlüssel eintragen“ führt direkt zur Einstellung. Antwortet Relay mit
  „gedrosselt“ (429) oder „abgeschaltet“ (410), sagt die App, dass der Schlüssel hilft.
- **Schlüssel geprüft (ab 1.66.0):** „Speichern“ fragt erst Relay, ob es den Schlüssel kennt. Ein falscher wird nicht
  gespeichert, und die App sagt, woran es liegt: eine Kennung (`app_id_…`, `key_id_…`) oder nur die gekürzte Anzeige
  statt des Schlüssels, oder ein Text, den Relay nicht kennt. Vorher speicherte sie alles, und erst das nächste Angebot
  scheiterte mit „Relay verlangt einen API-Schlüssel“. Beim Öffnen des Dialogs steht, ob Relay den gespeicherten
  Schlüssel noch annimmt (er selbst steht dort nicht, nur seine letzten vier Zeichen). Lehnt Relay ihn später ab, holt
  die App das Angebot ohne ihn, solange Relay das zulässt, und der Reiter „Bridge“ zeigt einen Hinweis. Mit Schlüssel
  ging bis 1.65.0 die Bridge von Solana aus nicht, und die Gebühren fehlten im Angebot; beides geht jetzt. Auch der
  Tausch auf Solana fragt Relay mit dem Schlüssel.
- **Wenn Relay Chains abschaltet (ab 2.4.1):** Relay kann einzelne Chains jederzeit aus- und wieder einschalten, am 01.01.2027 waren es nach einem
  Angriff auf Relay selbst zuerst alle. Die App kann das nicht ändern, sagt es jetzt aber: Oben steht, welche Chains gerade aus sind, und in der
  Auswahl stehen sie ausgegraut am Ende („Base (bei Relay gerade aus)“); bis 2.4.0 fehlten sie ohne ein Wort. Dein Guthaben auf diesen Chains ist
  davon nicht betroffen. Solange etwas aus ist, fragt die App alle fünf Minuten nach, mit „Jetzt nachsehen“ sofort. „Seite von Relay“ öffnet
  deren Störungsmeldungen. Sind drei oder mehr Chains der App aus, schicken auch die Bots nichts über Relay und warten, ohne das als Fehler zu zählen; Tausche auf Solana gehen dann nur über die anderen Quellen.

## HyperCore: Token in der Wallet, Bridge, Perps-Konto, Tauschen, große Blöcke (ab 1.27.0)

HyperCore ist Hyperliquids eigene Chain unter HyperEVM: Dort liegen die Konten der Börse Hyperliquid (Spot und
Perps). Deine Adresse (0x…) gilt auf beiden; das Guthaben auf HyperCore sieht man auf HyperEVM aber nicht.

- **In der Wallet:** Die Token deines Spot-Kontos auf HyperCore (z. B. HYPE, USDC) stehen in der Token-Liste mit dem
  Zusatz „HyperCore“ und ihrem Dollarwert (Kurs aus HyperCores Orderbuch) und zählen im Gesamtguthaben mit. Ein
  Tipp auf die Zeile öffnet den Tausch auf HyperCore. Ab 1.43.0 steht dort auch dein Perps-Konto („USDC · HyperCore
  Perps“ mit seinem Kontowert, offene Positionen eingerechnet).
- **Bridge (Reiter „Swap“ → „Bridge“, oberste Karte):** HYPE zwischen HyperEVM und HyperCore, in beide Richtungen.
  Nach HyperCore sendet die App die HYPE auf HyperEVM an `0x2222…2222`, die Adresse, die HyperEVM an HyperCore
  weiterreicht; sie kommen nach wenigen Sekunden an derselben Adresse auf HyperCore an („Max“ lässt 0,02 HYPE für Gas
  auf HyperEVM). Zurück signiert die App eine Überweisung auf HyperCore an dieselbe Adresse (`spotSend`), ohne Gas.
  Beim ersten Mal zieht HyperCore eine kleine einmalige Gebühr für das neue Konto ab. Von einer anderen Chain:
  „HYPE von einer anderen Chain holen“ stellt das Relay-Formular darunter auf HYPE auf HyperEVM, danach weiter mit der
  Karte oben (Relay bringt HYPE nicht direkt auf HyperCore).
- **Andere Token und USDC (ab 1.43.0):** In der Bridge-Karte wählt „Token“ neben HYPE auch USDC und jeden Token, den
  HyperCore mit einem ERC-20 auf HyperEVM verknüpft hat (z. B. USDT0, UBTC, UETH, USOL, XAUT0, und jeder solche, den
  du auf einer der beiden Seiten hast). Nach HyperCore überweist die App den ERC-20 an die Adresse dieses Tokens für
  HyperCore (`0x20…` und die Nummer des Tokens, z. B. `0x2000…010c` für USDT0); zurück signiert sie ein `spotSend` an
  dieselbe Adresse, HyperCore schickt den ERC-20 dann an deine Adresse auf HyperEVM (HyperCore nimmt dafür eine kleine
  Gebühr in HYPE, gesehen 0,00002 HYPE). USDC geht über die CoreDepositWallet von Circle (`0x6B9E…0A24`): eine
  Freigabe genau des Betrags, dann die Einzahlung in dein Spot-Konto. Hat ein Token auf HyperEVM mehr Nachkommastellen
  als auf HyperCore, geht nur der Teil hinüber, den HyperCore kennt; der Rest bleibt auf HyperEVM.
- **Perps-Konto (ab 1.43.0):** Die Karte „USDC zwischen Spot und Perps“ (unter der Bridge-Karte, sobald eines der
  beiden Konten USDC hat) überträgt USDC zwischen deinem Spot- und deinem Perps-Konto auf HyperCore (`usdClassTransfer`,
  von der App signiert, ohne Gebühr). Aus dem Perps-Konto geht nur, was Hyperliquid als abziehbar meldet. Die App
  handelt keine Perps; offene Positionen zeigt die Karte nur an.
- **HLP-Vault (ab 1.64.0):** Die Karte „USDC im HLP-Vault von Hyperliquid“ (Reiter „Swap“ → „Bridge“, sobald USDC auf
  HyperCore liegt) legt USDC in HLP an und holt es zurück. HLP ist der Market-Maker der Börse: Er stellt Kauf- und
  Verkaufsorders, übernimmt Liquidationen, und Gewinn wie Verlust teilen sich die Einleger. Nach jeder Einzahlung ist
  das Geld **4 Tage gesperrt**. Es kommt aus dem Perps-Konto (fehlt dort etwas, vorher aus dem Spot-Konto) und geht
  dorthin zurück. Die Karte zeigt, was angelegt ist, was es verdient hat, und die Rendite der letzten 12 Monate und 30
  Tage, aus Hyperliquids Zahlen gerechnet; in der Wallet zählt es mit. **Gemessen am 22.12.2026:** 2023 (ab Mai)
  +40 %, 2024 +61 %, 2025 +17 %, 2026 +9,9 %, größter Rückgang etwa 6 % (Punkte im Abstand von rund 12 Tagen, dazwischen
  kann es tiefer gewesen sein). Kein fester Zins, und das Risiko von Hyperliquid selbst bleibt. Lass genug USDC im
  Perps-Konto, wenn Bots auf Hyperliquid handeln.
- **Tauschen (Reiter „Swap“ → „HyperCore“):** auf HyperCores Orderbuch, z. B. HYPE gegen USDC. „Kurs holen“ liest
  das Orderbuch und zeigt, was etwa und mindestens ankommt. Die App sendet eine Order „sofort oder gar nicht“ (IOC)
  mit Preisgrenze (die gewählte Slippage hinter der letzten Stufe des Buchs, die der Betrag braucht): Was bis zur
  Grenze im Buch liegt, wird getauscht, der Rest verfällt. Vor dem Senden liest sie das Buch noch einmal und bricht
  ab, wenn weniger als das gezeigte Minimum herauskäme. HyperCore nimmt Orders erst ab 10 $; die Gebühr (ca.
  0,07 %) geht vom gekauften Token ab.
- **Große Blöcke von HyperEVM:** Ein kleiner Block fasst höchstens 3 Mio. Gas (einer je Sekunde), ein großer 30 Mio.
  (etwa einer je Minute). Eine ältere Ramses-Position braucht zum Auflösen manchmal mehr als 3 Mio. In der Wallet
  (unter der Token-Liste) und in der Bridge-Karte steht, welche Blöcke deine Wallet nutzt, mit „Große Blöcke
  einschalten“ bzw. „ausschalten“ (die Aktion `evmUserModify` auf HyperCore, von der App signiert). Dafür braucht die
  Wallet ein Konto mit Guthaben auf HyperCore (ramses.xyz nennt 0,1 HYPE). Solange große Blöcke an sind, wartet jede
  Transaktion der Wallet auf HyperEVM bis zu einer Minute, und die App erlaubt bis zu 30 Mio. Gas je Transaktion
  (1.26.2 ließ nur 3 Mio. zu, auch mit großen Blöcken).
- **Große Blöcke von selbst (ab 1.28.0):** Braucht eine Transaktion auf HyperEVM mehr als ein kleiner Block fasst
  (Rebalance, Auflösen oder Verringern einer Position, auch im Rechner-Bot, oder eine Seite im Browser der App),
  schaltet die App die Wallet für diese eine Transaktion auf große Blöcke und danach wieder auf kleine. Der Schalter
  von Hand ist dafür nicht mehr nötig. Kennt HyperCore die Wallet noch nicht, sendet die App vorher 0,1 HYPE von
  HyperEVM nach HyperCore (mit Benachrichtigung; sie bleiben dein Guthaben dort, zurück über die Bridge-Karte), aber
  nur, wenn danach noch 0,05 HYPE für Gas auf HyperEVM bleiben. Im Browser nennt die Bestätigung das vorher.
  Zurückgeschaltet wird erst, wenn keine Transaktion der Wallet mehr auf einen großen Block wartet, sonst beim
  nächsten Durchlauf; hast du die großen Blöcke selbst eingeschaltet, bleiben sie an. Klappt das Umschalten nicht,
  geht die Position ohne das Abholen der Rewards (wie in 1.26.2), und die Meldung sagt, warum.
- **Geprüft:** Die Signaturen sind gegen die Prüfwerte aus Hyperliquids SDK getestet und gegen Hyperliquids Server
  (mit einem leeren Wegwerf-Schlüssel: der Server erkannte bei Überweisung, Order und Block-Schalter genau dessen
  Adresse). Im App-Test spielt eine zweite lokale Chain HyperEVM, HyperCore prüft dort jede Signatur. Die Wege für
  andere Token und USDC (ab 1.43.0) sind an der Chain nachgelesen (Überweisungen an die Systemadressen, die
  CoreDepositWallet von Circle, die Rückwege von HyperCore); im App-Test geht USDT0 hin und zurück und USDC ins
  Perps-Konto. Mit echtem Geld nicht geprüft.

## Sicherheit

- **App-Sperre (ab 1.4.0):** Die App fragt beim Öffnen und nach einer wählbaren Zeit im Hintergrund (sofort,
  1 Minute, 5 Minuten, 15 Minuten, 1 Stunde; Standard 1 Minute) nach **Fingerabdruck, Gesicht oder der PIN des
  Handys**. Der Bot läuft gesperrt weiter. Dazu muss am Handy eine Displaysperre eingerichtet sein, sonst weist
  Optionen → Sicherheit darauf hin. Bei eingeschalteter Sperre zeigt Android in der Übersicht der zuletzt benutzten
  Apps kein Bild der App (ab Android 13).
- **Bestätigen mit Fingerabdruck/PIN:** Überweisungen, Tausche, Bridges, neue Positionen, Transaktionen und
  Signaturen im Browser der App und „Wallet entfernen“ brauchen zusätzlich Fingerabdruck, Gesicht oder PIN. App-Sperre und diese Bestätigung lassen sich nur
  mit Fingerabdruck/PIN abschalten oder abschwächen.
- Der private Schlüssel liegt **verschlüsselt** auf dem Handy: AES-256 mit einem Schlüssel im
  Android-Keystore, der das Gerät nicht verlassen kann. Er ist von Backups ausgenommen. **Ab 2.0.0** lässt er sich nach
  Fingerabdruck oder PIN anzeigen (vorher gar nicht). Ohne Displaysperre am Handy entfällt diese Frage: Richte eine ein. Eine Seed-Phrase
  speichert die App nur, wenn sie die Wallet selbst angelegt hat.
- Während der Eingabe sperrt die App Screenshots und Bildschirmaufnahmen.
- **Sicherung (ab 1.64.0):** Optionen → „Sicherung“ speichert Positionen mit Gewinn und Verlust, Einstellungen, Bots,
  Verlauf und die Tabelle in einer Datei, verschlüsselt mit deinem Passwort (AES-256, Schlüssel aus dem Passwort mit
  PBKDF2). **Der private Schlüssel ist nicht dabei**: Auf einem neuen Gerät trägst du zuerst ihn oder die Seed-Phrase
  ein, dann bringt „Sicherung zurückholen …“ den Rest zurück. Danach sind Bot und Bots aus, damit nichts doppelt
  läuft; angefangene Vorgänge werden nicht wiederholt (ab 1.65.0 auch die der Bots: Ein Umzug, der beim Sichern noch
  lief, steht dann in der Liste des Bots, damit du nachsiehst). Eine Sicherung passt nur zu ihrer Wallet. Ohne Passwort
  ist die Datei wertlos, auch für dich.
- **Freigaben (ab 1.64.0):** Optionen → „Freigaben“ zeigt, welche Verträge Token aus deiner Wallet nehmen dürfen, wie
  viel, und was sie gerade nehmen könnten, auch über Permit2 und für ganze Positionen („Alle Positionen“). „Entziehen“
  setzt die Freigabe mit einer Transaktion auf 0. Die App selbst gibt immer nur den Betrag frei, den sie braucht;
  Webseiten verlangen oft unbegrenzt. Geprüft werden die Token deiner Wallet und Positionen bei allen Verträgen, die
  die App kennt, und bei denen, die du seit 1.64.0 im Browser der App freigegeben hast. Öffentliche RPCs geben keine
  Liste aller früheren Freigaben heraus: Für einen anderen Vertrag trägst du seine Adresse ein.
- **Privat senden (ab 1.64.0):** Auf Ethereum und der BNB Chain warten Transaktionen öffentlich sichtbar auf ihren Block.
  Andere können vor deinem Tausch kaufen und danach verkaufen („Sandwich“). Die App schickt Tausche dort zuerst direkt
  an Block-Bauer (Ethereum: MEV Blocker, Flashbots; BNB Chain: PancakeSwap, 48 Club). Nimmt sie dort keiner oder ist
  sie nach 40 bzw. 12 Sekunden in keinem Block, geht dieselbe Transaktion den normalen Weg. Abschaltbar unter Optionen
  → „Privat senden“; eine eigene RPC-URL hat Vorrang.
- Der Bot verbindet sich nur mit den RPC-Adressen der Chains deiner Positionen und, wenn eingerichtet, mit
  Telegram. Der Pool-Finder lädt die öffentliche Pool-Liste von DefiLlama (`yields.llama.fi`, ohne Wallet-Adresse
  oder andere Daten von dir). Tauschen fragt KyberSwap (`aggregator-api.kyberswap.com`) und Velora (`api.paraswap.io`),
  die Bridge Relay (`api.relay.link`); sie bekommen dafür die Adresse der Wallet, Token und Betrag. Ab 1.59.0 fragt die
  App Merkl (`api.merkl.xyz`) mit der Adresse der Wallet nach ihren Rewards (vorher nur der Ernte-Bot). Fehlende Logos kommen von den
  oben genannten Logo-Seiten. Die Oberfläche selbst hat keinen Internetzugang. Der Browser der App lädt nur die Seiten
  der DEXe (aero.xyz, app.uniswap.org, pancake.xyz, www.sushi.com und die übrigen unter „DEXe“), DefiLlama und ab 2.0.0
  Seiten, die du selbst hereinlässt; der Schlüssel bleibt dabei im Bot-Teil der App: Die Webseite bekommt nur die Adresse und die fertigen
  Signaturen, die du bestätigt hast.
- Nach Updates fragt die App bei GitHub (`api.github.com` nach dem neuesten Commit von `main`, ab 1.9.0, dann
  `raw.githubusercontent.com`, Datei `release/version.json` dieses Repositorys aus genau diesem Commit; so ist ein
  neues Update sofort sichtbar und nicht erst nach einigen Minuten). Installiert wird nur, was du im Android-Installer bestätigst, und Android nimmt ein Update
  nur an, wenn es mit demselben Schlüssel signiert ist wie die installierte App. Wer den Keystore nicht
  hat, kann also kein Update unterschieben.
- **Optionen → Wallet → „Wallet entfernen“** löscht Schlüssel, Positionsdaten und Protokoll vom Handy. Die
  Positionen auf der Chain bleiben, wie sie sind.
- Ist der Schlüssel beim Start einmal nicht lesbar (das Android-Keystore ist z. B. direkt nach einem Update
  noch nicht bereit), bleibt der Bot eingeschaltet und versucht es alle 5 Minuten erneut. Klappt es dauerhaft
  nicht, die Wallet neu eintragen. Ein angefangener Rebalance geht danach weiter.
- Ein offener Rebalance gehört zu genau einer Wallet und einem Netzwerk. Trägst du mittendrin eine andere
  Wallet oder ein anderes Netzwerk ein, hält der Bot die Position mit einem Hinweis an, statt fremde Schritte
  weiterzuführen.
- Wer dein entsperrtes Handy hat, kommt mit eingeschalteter App-Sperre trotzdem nicht in die App, und der
  Schlüssel erscheint nur nach Fingerabdruck oder PIN. Nimm trotzdem ein eigenes Konto nur für den Bot und lass dort nicht mehr
  liegen als nötig.

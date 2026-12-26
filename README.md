# Conan Money

<img src="src/assets/logo.webp" width="96" alt="Logo von Conan Money">

**Conan Money** (bis 1.4.0 „Aero-Bot“) ist ein Bot für deine Liquiditätspositionen auf
**[aero.xyz](https://aero.xyz)**, auf **Uniswap V3** (ab 1.4.0), **Uniswap V4** (ab 1.9.0), **PancakeSwap V3** (ab 1.7.0, ab 1.31.0 mit CAKE-Farm auf BNB Chain), **SushiSwap V3** (ab 1.8.0), **QuickSwap V3** und **Camelot V3** (ab 1.11.0), **Pharaoh V3** (ab 1.12.0), **Blackhole CLMM** und **Thena Integral** mit Farming (ab 1.13.0), **up.** (ab 1.18.0), **Ramses V3** (ab 1.21.0), **Fables** (ab 1.34.0), **Nest** auf HyperEVM (ab 1.36.0), **KittenSwap** mit Farming auf HyperEVM (ab 1.37.0), **Hybra** auf HyperEVM (ab 1.38.0), **Supernova** mit Farming auf Ethereum (ab 1.39.0) und **Alandale** auf der Robinhood Chain (ab 1.40.0), auf Solana **Orca** und **Raydium** (ab 1.22.0). Die Android-App ist zugleich eine eigene Wallet mit App-Sperre, ab 1.21.0 auch für **Solana**: Tauschen über alle DEXe einer Chain (jeder Tausch nimmt automatisch den besten Weg: direkter Pool, KyberSwap oder Velora), Bridge zwischen Chains und nach Solana (Relay), Tauschen auf Solana über Jupiter, Raydium und Relay und ein Pool-Finder für alle EVM-Chains (DefiLlama, KyberSwap Earn, Merkl, GeckoTerminal). Ab 1.15.0 kommen **Bots** dazu, die selbstständig handeln: Sparplan, Kurs-Orders (Kauf-Limit, Gewinnmitnahme, Stop-Loss, Trailing-Stop, Preisalarm), Gas-Wächter, Zins-Optimierer (Stablecoins im besten Vault) und Ernte-Bot (Merkl-Rewards abholen und tauschen), mit Testmodus, Limits und Not-Aus. Läuft der Preis aus deiner
Range („out of range“), verdient die Position nichts mehr. Der Bot merkt das und stellt die Position
automatisch neu um den aktuellen Preis auf, **mit derselben ±-Spanne wie beim Start** (z. B. ±10 % oder
±0,5 %), außer du stellst von Hand eine andere ein. War sie gestakt, staked er sie wieder. Außerdem zahlt
er die Erträge wieder ein (**Auto-Compound**): ab 1.57.0 standardmäßig dann, wenn es sich nach dem Gas am meisten
lohnt, vorher spätestens alle 24 Stunden.

Es gibt den Bot in zwei Varianten. Beide haben denselben Kern und handeln gleich:

| | **Android-App** | **Bot auf einem Rechner** |
|---|---|---|
| Läuft auf | Android-Handy (ab Android 8) im Hintergrund, über WLAN oder mobile Daten | Server, Raspberry Pi oder PC mit Node.js |
| Bedienung | App zum Antippen | Datei `.env`, Log und Telegram |
| Positionen | beliebig viele, auf allen Aero-Chains gleichzeitig | eine je Bot |
| Positionen anlegen | aus dem Pool-Finder direkt im Bot (ab 1.7.0), oder im Browser der App auf aero.xyz; die neue Position erscheint von selbst in der App | auf aero.xyz mit MetaMask, Nummer in die `.env` |
| APR live, Gewinn/Verlust | ja | nein |
| Schalter Staken (AERO) / Entstaken (Gebühren) | ja | über `STAKEN` beim nächsten Rebalance |
| DEXe | Aero, Uniswap V3 (Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, Avalanche, Robinhood Chain, Unichain), Uniswap V4 (dieselben, ohne Hook oder mit einem Hook, der beim Ein- und Auszahlen keine Beträge verändern darf), PancakeSwap V3 (Base, Ethereum, Arbitrum, BNB Chain, ab 1.54.0 Robinhood Chain; auf BNB Chain ab 1.31.0 auch in der CAKE-Farm), SushiSwap V3 (Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon), QuickSwap V3 (Polygon), Camelot V3 (Arbitrum), Pharaoh V3 (Avalanche), Blackhole CLMM (Avalanche), Thena Integral (BNB Chain), Supernova (Ethereum), up., Ramses V3, Fables und Alandale (Robinhood Chain), Project X, HyperSwap V3, Ramses V3, Nest, KittenSwap und Hybra (HyperEVM) | Aero, Uniswap V3, Uniswap V4, PancakeSwap V3, SushiSwap V3, QuickSwap V3, Camelot V3, Pharaoh V3, Blackhole CLMM, Thena Integral, up., Ramses V3, Fables, Nest, KittenSwap, Hybra, Supernova oder Alandale über `DEX` |
| Wallet: Guthaben (mit Positionen und gestaktem Anteil), Empfangen (QR-Code), Senden, Tauschen, Verlauf; ab 2.0.0 mehrere Konten, neue Wallet, Adressbuch, Namen, QR-Scanner, Browser für jede Seite mit Vorschau | ja, mit App-Sperre (Fingerabdruck, Gesicht oder PIN) | nein |
| Bridge zwischen Chains (Relay) | ja (ab 1.8.0), ab 1.21.0 auch von und nach Solana | nein |
| Solana-Wallet: Guthaben, Empfangen, Senden, Tauschen (Jupiter, Raydium, Relay) | ja (ab 1.21.0) | nein |
| Solana-Positionen auf Orca, Raydium und Meteora (DLMM): anzeigen, anlegen, rebalancen, Compound, Schutz | ja (ab 1.22.0, Meteora ab 1.48.0, Schutz ab 1.58.0) | nein |
| Pool-Finder (Pools mit der höchsten APR auf allen EVM-Chains, mit Suche und Filtern; Hinweis auf einen besseren Pool) | ja | nein |
| Bots: Sparplan, Kurs-Orders, Gas-Wächter, Zins-Optimierer, Ernte-Bot (Merkl) | ja (ab 1.15.0) | nein |
| Rewards bei Merkl (Kampagnen für Pools und Vaults): anzeigen und abholen | ja (ab 1.59.0) | nein |
| Schlüssel | privater Schlüssel oder Seed-Phrase, verschlüsselt im Android-Keystore | privater Schlüssel in der Datei `.env` |

## Was der Bot genau macht

Er prüft regelmäßig den Preis (Standard: alle 30 Sekunden auf dem Rechner, alle 60 Sekunden in der App). Liegt der
Preis nah am Rand der Range (im äußeren Viertel, bei Ranges unter 0,5 % immer), prüft er alle 20 Sekunden, außerhalb
der Range alle 15 Sekunden. Ist die Position die Wartezeit lang **ohne Unterbrechung** außerhalb der Range
(Standard: 30 Sekunden, bis 1.53.0: 60 Sekunden, bis 1.2.3: 5 Minuten; kommt der Preis vorher zurück, beginnt die Zeit neu), legt er los:

1. **Aus dem Gauge holen**, falls gestakt. Die bis dahin verdienten AERO-Rewards gehen an dein Wallet.
2. **Liquidität abziehen** und die angefallenen Handelsgebühren einsammeln.
3. **AERO tauschen:** Die eben ausgezahlten AERO-Rewards tauscht er in die Pool-Tokens, damit sie in die
   neue Position fließen. Findet er keinen Pool zum Tauschen, bleiben sie im Wallet, und er sagt Bescheid.
   **Ab 1.57.0** tauscht er sie nur, wenn sie mindestens dreimal so viel wert sind wie das Gas für Freigabe und
   Tausch. Sonst (bei engen Ranges mit häufigen Rebalances oft nur wenige Cent) bleiben sie im Wallet, gehören
   weiter zur Position und gehen beim nächsten Rebalance mit den neuen Rewards in einem Tausch.
   **Gas (ab 1.57.0):** Sobald die Tokens im Wallet sind, prüft er, ob das ETH (bzw. BNB, POL …) für den Rest des
   Rebalance und die ersten Schritte des nächsten reicht. Wenn nicht, kauft er Gas aus dem Budget nach: WETH des
   Paars wandelt er um, sonst tauscht er einen Teil des Tokens mit dem größeren Anteil im Pool des DEX gegen WETH
   und wandelt das um (Gas für etwa 30 Transaktionen, höchstens 3 % des Budgets und 25 $; im Verlauf „Gas aus dem
   Budget nachgekauft“). Ist zu wenig ETH da, um eine Transaktion zu senden, senkt er zuerst die
   Gebühren-Obergrenze auf das, was das Guthaben deckt (bezahlt wird ohnehin nur der Grundpreis), und lässt den
   Reward-Tausch aus. Geht es trotzdem nicht, wartet der Rebalance, meldet einmal „⛽ Rebalance wartet: Zu wenig
   ETH für Gas …“ und schaut alle 5 Minuten nach (zählt nicht als Fehler). Bis 1.56.0 pausierte er nach 5 Fehlern
   „insufficient funds for intrinsic transaction cost“ eine Stunde lang.
4. **Tauschen**, sodass das Verhältnis der beiden Tokens zur neuen Range passt. Getauscht wird im selben Pool.
   **Ab 1.64.0** fragt er vorher auch KyberSwap und Velora und nimmt deren Weg, wenn er nach dem zusätzlichen Gas mehr
   bringt (mindestens 0,01 %, und das Mehr muss das Gas anderthalbmal decken; ohne Dollar-Kurse erst ab 0,2 %). Er gibt
   dafür nur genau den Betrag frei. Scheitert der Weg oder antwortet keiner in 6 Sekunden, tauscht er wie bisher im
   eigenen Pool. Gilt auch für Compound und Auflösen. Gemessen am 22.12.2026 (15 Paare auf Base, BNB Chain und
   Polygon): bei 500 $ meist 0,03 bis 0,2 % mehr, bei 5.000 $ 0,2 bis 1 %, in dünnen Pools bis 1,9 %, in den größten
   Stablecoin- und WBNB-Pools nichts.
5. **Neue Position anlegen** um den aktuellen Preis: mit derselben ±-Spanne wie die Position, mit der du
   angefangen hast (z. B. −10 % / +10 %), oder mit der Spanne, die du von Hand eingestellt hast.
6. **Nachlegen (ab 1.3.0):** Was beim Anlegen nicht ins Verhältnis gepasst hat, tauscht er passend und zahlt es
   in dieselbe neue Position ein, bis höchstens 1 % des Werts übrig ist (bis zu 4 Runden, nur solange es mehr
   bringt als das Gas kostet). Das ist vor allem bei sehr engen Ranges wichtig, z. B. ±0,035 % bei EURC/USDT:
   Bewegt sich der Preis zwischen Tausch und Anlegen nur ein wenig, passt sonst nur ein Teil hinein. Bis 1.2.5
   blieb der Rest bis zum nächsten Rebalance im Wallet liegen, im schlimmsten Fall der größte Teil.
7. **Neue Position staken**, wenn die alte gestakt war (einstellbar).

Gleich danach liest er die neue Position, und die offene App zeigt sie sofort mit Range, Wert und APR, zusammen
mit der Benachrichtigung „✅ Rebalanced“ (ab 1.2.5; bis 1.2.4 standen unter der neuen Nummer bis zur nächsten
Prüfung noch die Zahlen der alten Position). Kennt die Node die neue Position noch nicht, steht kurz „Daten werden
gelesen …“, und der Bot schaut nach 15 Sekunden wieder.

**Auto-Compound** (ab 1.57.0 „automatisch (nach Gas)“, sonst spätestens alle 1 bis 24 Stunden): Bei einer ungestakten Position sammelt der Bot
die Handelsgebühren ein und zahlt sie in dieselbe Position ein. Bei einer gestakten entstakt er sie,
tauscht die AERO-Rewards in die Pool-Tokens, zahlt sie ein und staked sie wieder. Von selbst compoundet er
nur, wenn die Erträge mindestens doppelt so viel wert sind wie das Gas dafür.
Ab 1.53.0 tauscht er Rewards, die nur in einem der beiden Token ankommen, immer passend und zahlt sie ein. Bisher
blieben sie im Wallet, solange der Tausch unter 0,1 % des Werts der ganzen Position lag. Bei einer gestakten
Position kostete das Entstaken und Staken trotzdem Gas. Geht doch einmal nichts hinein (z. B. weil der Preis die
Range verlassen hat), sagt die Meldung das jetzt, statt „aufgestockt“.

**Rest im Wallet (ab 1.3.0):** Liegt vom Bot noch ein Rest im Wallet, der mindestens 3 % des Werts ausmacht
(z. B. aus einem Rebalance mit Version 1.2.5 oder älter), zahlt er ihn ohne Rebalance in die Position ein, auch
wenn Auto-Compound aus ist. Das läuft wie ein Compound: bei einer gestakten Position erst nach der
Mindest-Stakezeit. Klappt es nicht ganz (z. B. weil der Preis gerade am Rand der Range steht), versucht er es
nach einer Stunde wieder.

Dabei gilt:

- Der Bot nimmt **nur die Tokens aus der Position**, die beim Entstaken ausgezahlten AERO und kleine Reste
  vom letzten Mal. Anderes Guthaben im Wallet fasst er nicht an. Er sendet nie etwas an fremde Adressen.
- Jede Transaktion wird vor dem Senden vermerkt. Stürzt der Bot ab, wird die App beendet oder fällt der
  Strom aus, macht er beim nächsten Start **an derselben Stelle weiter**, ohne etwas doppelt auszuführen.
- Kommt eine Transaktion nicht in einen Block, sendet er sie nach 45 Sekunden noch einmal mit höherer Gebühr
  (dieselbe Transaktion, ab 1.28.1; siehe „Hängende Transaktionen“). Hängt sie trotzdem länger als 15 Minuten,
  bricht er sie mit einer Ersatz-Transaktion ab.
- Wurde die Position zwischendurch von Hand aufgelöst, bricht er ab und rührt nichts an. Dasselbe gilt,
  wenn sie mitten in einem Rebalance oder Compound das Wallet verlässt (an eine andere Adresse geschickt,
  auf aero.xyz gestakt oder geschlossen): Er zahlt nie in eine Position ein, die nicht mehr deinem Wallet
  gehört. Nur wenn die alte Position schon geleert war und erst danach geschlossen wurde, legt er die neue
  trotzdem fertig an. Die App nimmt eine geschlossene, geleerte oder weggeschickte Position nach ein paar
  Minuten von selbst heraus (siehe „Positionen und Modus“).
- Schutz vor Preissprüngen (Slippage), Tageslimit für Rebalances und Gaspreis-Grenze sind eingebaut.
- Auf Wunsch meldet er jeden wichtigen Schritt per Telegram, die App zusätzlich als Benachrichtigung.

**Zuverlässiger Rebalance (ab 1.9.3):**

- **In einem Zug:** Ein Rebalance läuft in einem Durchgang durch alle Schritte (Entstaken, Abziehen, Tauschen,
  Anlegen, Nachlegen, Staken). Bisher wartete der Bot nach jedem Problem auf die nächste Prüfung, im Hintergrund
  oft Minuten.
- **Fehler:** Ein fehlgeschlagener Schritt wird nach 2, 4, 8 und 15 s gleich noch einmal versucht. Nach 5 Fehlern
  in Folge hält er nicht mehr ganz an: Er pausiert 5 min, beim nächsten Mal 15, 30 und 60 min, und macht dann von
  selbst weiter. „Jetzt weiter“ an der Position startet sofort.
- **Nachhinkende Knoten:** Öffentliche RPCs antworten aus mehreren Knoten, und einer kann ein, zwei Blöcke hinter dem
  sein, der die Bestätigung geliefert hat. Bisher konnte der Bot dann direkt nach dem Entstaken glauben, die Position
  liege noch im Gauge, und den Rebalance abbrechen. Oder er sah nach dem Abziehen das alte, kleinere Guthaben und
  legte die neue Position mit weniger an. Jetzt liest er Guthaben und Besitz der Position am Block seiner letzten
  Transaktion, wartet vor jedem Schritt, bis die RPC diesen Block kennt, und nimmt nie eine schon benutzte Nonce.
  Scheitert eine Gas-Schätzung oder Probe-Ausführung nur, weil der Knoten die letzte Freigabe noch nicht kennt, zählt
  das nicht als Fehler: Der Bot prüft am Block seiner letzten Transaktion nach und versucht es Sekunden später neu.
- **Enge Ranges:** Die Mindestbeträge beim Anlegen, Einzahlen und Abziehen hingen bisher an den Beträgen. In einer
  Range von ±1 % ändert aber schon 0,01 % Preisbewegung den Anteil eines Tokens um 1 %. So scheiterte das Anlegen
  oft mit „Price slippage check“. Jetzt scheitert es nur, wenn sich der **Preis** um mehr als die Slippage bewegt.
- **Volle Summe:** Was nicht in die neue Position passt, tauscht der Bot passend und legt es nach, schon ab 0,3 %
  des Werts (bisher 1 %). Die neue Range wird um den Preis **nach** dem eigenen Tausch gelegt. In dünnen Pools
  verschiebt der Tausch den Preis, und die Range wäre sonst gleich schief. Bei Uniswap V4 steht die Menge beim
  Anlegen fest. Der Bot nimmt so viel, wie bei 0,05 % Preisbewegung noch passt (bisher: alles minus Slippage, das
  scheiterte in engen Ranges schon bei kleinsten Bewegungen), und legt den Rest gleich nach.
- **Weniger Transaktionen beim Nachlegen und Compound:** Ein Tausch lohnt sich dort erst ab 0,1 % des Werts der
  ganzen Position (bisher 0,1 % des kleinen Rests). Ein kleineres Ungleichgewicht bleibt als Rest im Wallet und
  spart Tausch und Freigaben.
- **Speichern klappt nicht:** Dann hält der Durchlauf sofort an und sendet nichts weiter, damit der Stand nach einem
  Neustart stimmt.
- **Mindest-Stakezeit:** Der Bot wartet nur, wenn die Position seit dem Staken länger **im Bereich** war (und AERO
  verdient hat), als das Warten noch dauert. Die Zeit außerhalb des Bereichs zählt nicht mehr mit. Bei manchen
  Gauges auf Base dauert die Frist 1.500 Blöcke, also 50 Minuten. Im Protokoll steht, bis etwa wann er wartet.
  Ab 1.11.2 zählt auch, wie lange die letzten Positionen im Bereich blieben (siehe „AERO-Rewards in der
  Mindest-Stakezeit“).
- **Preis springt aus dem neuen Bereich:** Die Pause ist erst 3 min lang, bei Wiederholung 8 und 15 min (bisher
  immer 15 min).

**Hängende Transaktionen (ab 1.28.1):** Bisher wartete der Bot bei einer Transaktion, die nicht in einen Block kam,
bis zu 15 Minuten, bevor er etwas tat. Dazwischen beendete er die Prüfung, und im Hintergrund kam die nächste oft
erst Minuten später (Android lässt Wecker im Standby nur ab und zu klingeln). Die Position stand so lange auf
„in Arbeit“. Ursachen sind meist zu niedrige Gebühren: Der Grundpreis für Gas steigt nach dem Signieren, oder volle
Blöcke nehmen erst Transaktionen mit mehr Priority-Fee (der Tausch geht mit 1 wei raus, siehe „MEV-Steuer“). Jetzt:

- **Schneller nachsenden:** Ist eine Transaktion nach 45 Sekunden nicht im Block (auf HyperEVM mit großen Blöcken
  nach 2,5 Minuten), signiert der Bot **dieselbe** Transaktion noch einmal mit höherer Gebühr: gleiche Nonce, gleicher
  Inhalt, mindestens ein Viertel mehr und mindestens die übliche Gebühr der Chain. Nur eine Version kann in einen
  Block kommen, und jede bewirkt dasselbe; der Bot achtet auf alle. Das geht bis zu viermal, im Protokoll steht
  „mit höherer Gebühr neu gesendet“. Erst wenn auch das nicht hilft, bricht er sie nach 15 Minuten ab.
- **Im selben Durchlauf warten:** Solange eine Transaktion offen ist, prüft der Bot weiter, statt den Durchlauf zu
  beenden (bis zu 10 Minuten am Stück; das Handy bleibt dafür wach). Danach geht es sofort mit dem nächsten Schritt
  weiter.
- **An alle Knoten:** Eine signierte Transaktion geht an alle öffentlichen RPCs der Chain, nicht nur an einen. Ein
  Knoten kann sie annehmen und trotzdem nicht weitergeben. Mit einer eigenen RPC-URL in den Einstellungen geht sie
  nur dorthin (das kann eine private RPC sein).
- **Ältere Transaktion blockiert:** Hängt eine frühere Transaktion der Wallet (z. B. aus dem Browser der App oder
  einem anderen Bot), wartet jede spätere dahinter. Der Bot meldet das und ersetzt sie nach 5 Minuten durch eine
  leere Transaktion an die eigene Adresse.
- Auch Tausche, Bots, Zap und Bridge der App senden eine wartende Transaktion nach 45 Sekunden mit höherer Gebühr
  neu.
- **HyperEVM:** Die großen Blöcke haben einen eigenen Grundpreis für Gas (`eth_bigBlockGasPrice`). Eine Wallet auf
  großen Blöcken zahlt jetzt den höheren der beiden.
- **iPhone und iPad (Web-App):** Dort hängt meist keine Transaktion, sondern iOS hält die App an, sobald sie nicht
  vorne ist. Was die Web-App dagegen tut, steht unter „Was anders ist als auf Android“.

**Zu dünne Pools beim Rebalance (ab 1.11.0):** In einem Pool mit wenig Liquidität kann schon der Tausch ins
Verhältnis den Preis weit verschieben. Bisher tauschte der Bot dann trotzdem alles: Der Preis lief aus der neuen
Range, er tauschte zurück, plante neu, und am Ende war ein Teil des Betrags durch die Preiswirkung verloren. Jetzt
rechnet er vor dem Tausch mit dem Quoter (Preis nach dem Tausch), wie viel in der Position landet, bewertet zu dem
Preis, der vorher galt (Arbitrage holt ihn zurück). Kommen mit dem ganzen Tausch weniger als 90 % hinein, sucht er
die Tauschmenge, bei der am meisten hineinkommt, tauscht nur so viel und sagt einmal Bescheid: „Der Pool ist zu dünn
für den ganzen Tausch …“, mit dem Hinweis auf eine breitere Range oder einen größeren Pool. Der Rest bleibt im
Wallet und wird nachgelegt, sobald es passt. Im Test (Uniswap-Pool mit wenig Liquidität, Preis 25 % aus der Range)
verlor der alte Ablauf 31 % Preiswirkung mit drei Tauschen, der neue 0,6 % mit einem.

Der Bot funktioniert auf allen Chains, auf denen Aero läuft (Base, OP Mainnet, Arbitrum, Ethereum, Ink,
Robinhood Chain, Arc): Die Aero-Verträge haben überall dieselben Adressen. Für Base, OP Mainnet, Arbitrum,
Ethereum und Ink kennt er zusätzlich den Reward-Token und die Dollar-Stablecoins. Auf Robinhood Chain und Arc
lernt er den Reward-Token erst beim ersten Entstaken (bis dahin fehlt die AERO-APR), und das Gas zählt dort
weder im Gewinn/Verlust noch bei der „Lohnt-sich“-Prüfung des Compounds mit (auf Arc wird Gas in USDC
bezahlt). Compoundet wird dort nach Plan. Die App verwaltet Positionen auf mehreren Chains gleichzeitig,
z. B. eine auf Base und zwei auf Robinhood Chain.

## Wichtig: MetaMask und der private Schlüssel

Ein Bot kann nicht in MetaMask klicken. Er braucht den **privaten Schlüssel** des Kontos, um selbst
Transaktionen zu unterschreiben. Wer diesen Schlüssel hat, hat volle Kontrolle über das Konto. Deshalb:

1. **Leg in MetaMask ein eigenes Konto nur für den Bot an** (Kontoauswahl → „Konto hinzufügen“), z. B. „Conan Money“.
   Nimm nicht dein Hauptkonto.
2. Bring die Position in dieses Konto. Am einfachsten: auf aero.xyz mit dem neuen Konto eine neue Position
   anlegen, in der App geht das direkt im Browser der App (siehe unten). (Eine bestehende Position müsstest
   du erst entstaken und kannst sie dann als NFT ins neue Konto senden.)
3. Schick etwas ETH für Gas auf das Bot-Konto, und zwar auf jeder Chain, auf der eine Position liegt. Auf
   Base reichen 0,002 ETH für sehr viele Rebalances; auf Ethereum kostet jeder Rebalance ein Vielfaches. Auf
   Arc zahlt man Gas in USDC.
4. Privaten Schlüssel exportieren: in MetaMask das Bot-Konto wählen → Kontomenü (⋮) → **Kontodetails** →
   **Privaten Schlüssel anzeigen** → Passwort eingeben → kopieren. (Je nach MetaMask-Version heißen die
   Menüpunkte leicht anders.)
5. Den Schlüssel **nur** in die App oder in die Datei `.env` auf dem Rechner des Bots eintragen.
   Nie in einen Chat, eine E-Mail oder ein Online-Dokument kopieren.

Für **iPhone und iPad** gibt es die App ab 1.19.0 als **Web-App**: dieselbe Oberfläche und derselbe Bot, über
Safari zum Home-Bildschirm hinzugefügt. Der Bot prüft dort nur, solange die App offen ist (siehe
[„iPhone und iPad“](#iphone-und-ipad-web-app-ab-1190)).

In der App geht statt des Schlüssels auch die **Seed-Phrase** (geheime Wiederherstellungsphrase). Die App
leitet daraus die Konten genauso ab wie MetaMask (Konto 1, Konto 2, …), du wählst das Bot-Konto, und sie
speichert nur dessen privaten Schlüssel. Bedenke aber: Die Seed-Phrase öffnet **alle** Konten deiner
Wallet. Sicherer ist es, nur den privaten Schlüssel des Bot-Kontos einzugeben.

## Android-App

### Installieren

1. Die APK aufs Handy bringen und antippen. Am einfachsten im Handy-Browser diesen Link öffnen, dann lädt
   sie direkt herunter:
   [Conan Money herunterladen (aero-bot-2.1.0.apk)](https://github.com/hanoi96international-gif/Trading-bot-/raw/main/release/aero-bot-2.1.0.apk).
   Die Version steht im Dateinamen, so verwechselt man sie nicht mit einer älteren Datei in den Downloads
   (dort alte `aero-bot…apk` am besten vorher löschen). Die Datei heißt weiter `aero-bot…`, auch nach der
   Umbenennung in Conan Money: Ältere Versionen der App laden Updates nur unter diesem Namen. Im Repository liegt sie unter `release/`, zusammen mit
   `aero-bot.apk` (immer die neueste Version, gleiche Datei) und den Prüfsummen in `aero-bot.apk.sha256`.
   Oder per USB-Kabel, Google Drive o. ä. aufs Handy kopieren.
2. Android fragt, ob die App, mit der du sie öffnest (Dateimanager oder Browser), Apps installieren darf:
   **„Aus dieser Quelle zulassen“** einschalten, zurück, „Installieren“.
3. Google Play Protect warnt eventuell, weil die App nicht aus dem Play Store kommt und Google sie nicht
   kennt: „Weitere Details“ → **„Trotzdem installieren“**. Bietet der Dialog **„App scannen“** bzw. „App zur
   Sicherheitsprüfung senden“ an, kann man das tippen: Google prüft die APK dann und kennt sie danach. Ganz
   abschalten lässt sich die Warnung nicht durch den Code der App (siehe „Play-Protect-Warnung“ unten).

Für ein Update die neue APK einfach darüber installieren; Einstellungen und Schlüssel bleiben erhalten. Das
klappt nur, wenn die neue APK mit demselben Schlüssel signiert ist wie die alte (siehe „Selbst bauen“).

**Updates in der App (ab Version 1.2.0):** Die App schaut auf GitHub nach einer neuen Version: beim Öffnen,
alle 5 Minuten, solange sie offen ist, und jede Stunde, wenn der Bot im Hintergrund läuft (bis 1.2.1: beim
Öffnen höchstens alle 30 Minuten, im Hintergrund alle 6 Stunden). Gibt es eine, steht auf der Übersicht oben
**„Update verfügbar“** mit den Neuerungen, der Reiter Übersicht bekommt einen Punkt, und ist die App zu,
kommt eine Benachrichtigung. „Jetzt aktualisieren“ lädt die neue APK,
prüft Größe, Prüfsumme und dass sie mit demselben Schlüssel signiert ist, und öffnet den Android-Installer;
dort „Aktualisieren“ tippen. Beim ersten Mal fragt Android, ob Conan Money Apps installieren darf: **„Aus dieser
Quelle zulassen“** einschalten und zurück, dann geht es von selbst weiter. Unter Einstellungen → App sucht
„Nach Updates suchen“ sofort. Wer noch 1.1.0 oder älter hat, installiert die neue Version einmal von Hand,
ältere Versionen kennen diese Funktion noch nicht.

### Aufbau der App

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

### Einrichten

0. Noch keine Wallet? **„Neue Wallet anlegen“** (ab 2.0.0) erzeugt eine mit zwölf Wörtern zum Aufschreiben, siehe
   [unten](#mehrere-konten-neue-wallet-adressbuch-scanner-ab-200).
1. **Privaten Schlüssel** des Bot-Kontos einfügen. Oder unter „Seed-Phrase“ die Wörter eingeben,
   „Konten anzeigen“ tippen und das Konto wählen. Die Adressen stehen dabei, vergleiche sie mit MetaMask.
2. „Speichern und weiter“.

Ein Netzwerk musst du nicht wählen: Jede Position merkt sich ihre Chain. Auf der Übersicht steht für jede
Chain mit Position, ob die Verbindung steht und wie viel Gas-Guthaben das Konto dort hat.

**Netzwerke einstellen** (Optionen, das Zahnrad oben auf der Übersicht → „Netzwerke“): Für jede Chain lässt sich eine eigene
RPC-URL und die höchste Base-Fee eintragen, leer heißt Standard. Ein eigener Zugang von Alchemy, QuickNode
o. ä. ist zuverlässiger als die öffentlichen. Eigene Adressen müssen mit `https://` beginnen. `http://`
nimmt die App nur für eine eigene Node im Heimnetz an (z. B. `http://192.168.1.20:8545`), weil sonst jemand
im selben WLAN dem Bot falsche Preise unterschieben könnte. Gehört die RPC zu einer anderen Chain, meldet
die App das, statt mit ihr zu arbeiten.

**Ersatz-RPCs (ab 1.2.4):** Öffentliche RPCs wie `mainnet.base.org` begrenzen die Anfragen pro Minute und
antworten dann mit „HTTP 429“. Dann fragt die App sofort über eine Ersatz-RPC derselben Chain weiter
(Base: publicnode.com, drpc.org, 1rpc.io; Arbitrum, OP Mainnet und Ethereum ebenso, Ink über die zweite
offizielle RPC) und nach zwei Minuten wieder über die eigentliche. Vorher prüft sie, ob die Ersatz-RPC wirklich
zur Chain gehört. Ist eine eigene RPC eingetragen, ist die öffentliche der Chain die erste Ersatz-RPC. Eine
signierte Transaktion schickt die App nur nach einem eindeutigen 429 noch einmal über eine andere RPC; nach
einem Timeout könnte sie schon angekommen sein, dann prüft der Bot das in der nächsten Runde. Im Protokoll
steht, wenn die App ausweicht.

**Weniger Anfragen (ab 1.9.1):** Lesende Aufrufe, die zur selben Zeit anfallen (Guthaben, Preise, Positionen),
schickt die App gebündelt über den Vertrag Multicall3 (`0xcA11…CA11`, auf allen Chains der App vorhanden) statt
einzeln, und sie stellt sie parallel statt nacheinander. Das Guthaben aller Chains braucht so beim ersten Laden etwa
80 statt rund 1.000 Anfragen; die öffentlichen RPCs antworten seltener mit 429, und alles ist schneller da. Fehlt
Multicall3 auf einer Chain, fragt die App dort wie früher einzeln.
Ab 1.9.2 braucht auch die Prüfung einer Aero-Position (im Hintergrund standardmäßig jede Minute, bei offener App
alle 15 s) nur noch 2–3 Anfragen statt 5–6, so wenig wie bei Uniswap: Die APR-Raten (Mittel über Stunden) liest die
App höchstens alle 10 Minuten neu, Liquidität, Preise und Erträge weiter bei jeder Prüfung; die Mindest-Stakezeit
braucht keine Blocknummer mehr, sobald sie vorbei ist.

### Positionen auf aero.xyz anlegen (Browser der App)

Auf der Übersicht auf **Browser** tippen (ab 1.16.0; die Liste nennt alle Seiten, die die Wallet
der App bekommen: die Seiten aller DEXe, DefiLlama und LlamaSwap, dazu ein Feld für jede andere Adresse, die dann im
normalen Browser des Handys aufgeht) oder unter „Finden“ → „DEXe“ (Aero ausgewählt) bei aero.xyz auf „Öffnen“. Im Browser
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
- Der Browser öffnet nur die Seiten aus der Liste (die DEXe, DefiLlama und LlamaSwap). Links zu anderen Seiten
  (X, Discord, Docs) öffnen sich im normalen Browser des Handys, und andere Seiten bekommen die Wallet nie.

### Mit Seiten verbinden: WalletConnect (ab 1.25.0)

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

### Positionen und Modus

Positionen, die du im Browser der App anlegst, kommen von selbst (siehe oben). Ältere Positionen oder solche,
die du mit MetaMask angelegt hast, fügst du unter **„Vorhandene Position hinzufügen“** hinzu: Netzwerk wählen,
die Nummer eintragen (sie steht auf aero.xyz bei der Position, z. B. `#12345`) und „Hinzufügen“. Danach
fragt die App wie oben, wie der Bot sie verwalten soll. Alle Positionen der Wallet findet **„Positionen der Wallet
suchen (alle DEXe, auch gestakte)“**; ab 1.22.0 auch die in einem Gauge von Aero oder up. gestakten (deren NFT liegt
im Gauge, nicht im Wallet). **Ab 1.25.0 sucht die App bei jedem Start** von selbst
(und wenn sie nach mehr als einer halben Stunde wieder nach vorne kommt) alle Positionen der Wallet auf allen DEXen
und Chains, auch die gestakten, auf Android wie auf dem iPhone, und übernimmt neue im Modus „Nur beobachten“
(bis 1.24.2 nur beim ersten Start auf einem Gerät ohne Positionen). Eine Position, die du **von Hand entfernt**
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
ihre ganze Liquidität ab oder schickst du sie an eine andere Wallet, merkt die App das bei der nächsten Prüfung. Die
Position bekommt den Hinweis **„Nicht mehr da“** mit dem Grund. Bestätigt sich das über mindestens 3 Minuten und
3 Prüfungen, nimmt die App sie aus Übersicht und Positionen, und es kommt eine Benachrichtigung („🗑️ Entfernt · …“).
So lange wartet sie, weil eine Node, die ein paar Blöcke hinterherhinkt, eine gerade erst angelegte Position noch
nicht kennen kann. Taucht die Position in der Zeit wieder auf, bleibt alles, wie es ist. Während eines Rebalance
oder Compound entfernt die App nie etwas. Auf der Chain ändert das Entfernen nichts, Tokens im Wallet bleiben, wo sie
sind. Bis 1.2.3 blieb so eine Position mit „Angehalten“ und alten Zahlen stehen.

„Position entfernen“ nimmt sie nur aus der App, auf der Chain bleibt sie, wie sie ist. Ist bei ihr gerade
ein Rebalance oder Compound nicht fertig, warnt die App: Wer dann „Trotzdem entfernen“ wählt, findet die schon
abgezogenen Tokens im Wallet, der Bot kümmert sich nicht mehr darum. Besser erst fertig laufen lassen.

Dasselbe gilt, wenn du mitten in einem Rebalance oder Compound eine Position von „Automatisch“ auf „Aus“
oder „Nur beobachten“ stellst oder den Bot ganz ausschaltest: Die App fragt nach, denn der Vorgang bleibt
dann stehen, und die schon abgezogenen Tokens liegen im Wallet, bis der Bot wieder automatisch läuft.

### Im Hintergrund laufen lassen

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

### Wert der Position (ab 1.3.0)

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

### Staken oder Gebühren (ab 1.3.0)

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

### Pool-Finder (ab 1.3.0, überarbeitet in 1.4.0, 1.8.0, 1.14.0, 1.18.0, 1.20.0, 1.23.0, 1.24.0, 1.31.0, 1.33.0, 1.35.0, 1.44.0, 1.60.0 und 1.66.1 bis 1.66.3)

**Neu in 1.66.3:**
- **Uniswap-V4-Pools mit Hook** stehen jetzt in der Liste, und der Bot kann dort anlegen. Ein Hook ist ein Zusatzvertrag, der bei jedem
  Tausch mitredet. Bisher ließ die App alle solchen Pools weg. Die Regel steht unter „Uniswap V4“: Bei Ein- und Auszahlungen
  darf der Hook nichts zu sagen haben, und ein Tausch darf höchstens 3 % kosten. Das sind am 23.12.2026
  53 Pools ab 10.000 $, zum Beispiel HYPE/USDC auf Unichain, cbHYPE/USDC auf Base oder BUILDOUT/USDT auf der BNB Chain.
- **Was der Hook kostet, siehst du sofort:** Auf der Karte steht ein farbiger Streifen („1 % je Tausch · 0,7 % behält der Hook, 0,3 % die
  Einzahler“), beim Anlegen oben ein Kasten mit der Zahl in groß, in der letzten Frage dazu der Betrag in Dollar für deinen
  Tausch, und an der Position bleibt der Streifen stehen. Die App misst das an der Chain, sie glaubt keiner Quelle. Die APR rechnet
  nur mit dem Teil, den du als Einzahler bekommst.
- **Solana-Token, die bei jedem Transfer etwas einbehalten** (zum Beispiel der Quanten-Korb QUANTUM, 0,5 %), kann die App jetzt auch. Der
  gleiche farbige Hinweis steht auf Karte, Formular und Position. Einmal anlegen kostet dort etwa 0,5 % des Einsatzes, jeder Rebalance
  etwa 0,75 %. Über 3 % lehnt die App ab, bei Meteora nimmt sie solche Token nicht.
  Das gilt für jeden Solana-Pool der Liste, nicht nur für die Körbe: Die App liest die Gebühr der Token auf dem Bildschirm selbst von der
  Chain, denn keine Quelle nennt sie. Am 23.12.2026 waren es gut 200 Token mit bis zu 10 %, zum Beispiel die Token auf OpenAI und
  Anthropic mit 1 %. Wo die App nicht einzahlt, fehlt auf der Karte auch der Knopf „Im Bot anlegen“.
- **Solana-Wallet sofort da:** Wer die App mit einer Seed-Phrase neu einrichtete, sah bis zum nächsten Start „Solana-Wallet einrichten“,
  obwohl der Schlüssel schon gespeichert war. Und war der Schlüsselspeicher des Handys beim Start kurz nicht bereit, ließ der Bot die
  Positionen auf Solana bis zum nächsten Start liegen. Beides behoben.
- **Neue Pools sofort nach dem Update:** Die Pools, die mit einer neuen Version dazukommen, fragt die App beim ersten Öffnen gleich ab.
  Bisher zeigte sie bis zu eine Stunde lang noch die gemerkte Liste. „Pools“ und „ETFs, Aktien“ zeigen dieselben Pools
  auf ETFs, Aktien, Metalle, Rohstoffe und Körbe.
- **Pool-Finder ruckelt nicht mehr mit Solana-Wallet:** Jede Abfrage der Solana-Wallet im Hintergrund baute die ganze Liste neu auf, auch
  mitten beim Lesen. Jetzt nur noch, wenn sich in der Liste etwas ändert.
- **„lädt …“ bleibt nicht mehr stehen.** Wer im Suchfeld stand, während die Liste geladen wurde, sah danach weiter „lädt …“, und
  „Aktualisieren“ blieb gesperrt, bis er das Feld verließ. Jetzt zeigt die Karte auch beim Tippen, wann alles da ist (Pools,
  Vaults und ETF & Aktien).
- **QuickSwap, Camelot, Blackhole und Thena:** Auch hier zieht die App bei „APR je Range“ jetzt ab, was der Pool weit weg vom Preis
  gezählt hat (siehe „Ausreißer zählen nicht mit“ bei 1.66.2). Vorher galt dort nur eine grobe Grenze.
- **Orca und Raydium auf Solana:** „APR je Range“ rechnet mit den Gebühren, die der Pool selbst meldet, statt mit Umsatz mal
  Gebührensatz. Raydium lässt in der eigenen Zählung einen Teil der Tausche aus (bei WSOL/USDC etwa ein Viertel): Wo GeckoTerminal
  mehr sieht, gilt dessen Umsatz, höchstens das Doppelte.
- **QuickSwap und Camelot:** Welcher Teil der Gebühren bei den Positionen ankommt, liest die App jetzt aus dem Pool. Bei USDC/USDT0
  auf Polygon war die APR etwa 18 % zu hoch (die Quelle nennt die ganzen Gebühren), bei MYST/USDC etwa 15 % zu niedrig.
- **Neue Positionen aus dem Browser** erscheinen nach einer Zeit ohne Netz schneller: Solange die App offen ist, schaut sie alle 15
  Sekunden nach statt nach bis zu 5 Minuten.

**Neu in 1.70.2: „Letzte Stunde“.** Unter den Gebühren steht, was die letzte Stunde allein aufs Jahr gerechnet ergibt: ihr Handel (DexScreener) mit der Gebühr und der Liquidität von
jetzt. In Pools mit wechselnder Gebühr und nachts weicht sie oft um ein Mehrfaches vom Tag ab; für die Entscheidung zählt eher der ganze Tag. Fehlt eine Angabe, fehlt die Zeile.

**Neu in 1.66.2: „APR je Range“ steht auf den Büchern der Pools.** Jeder Pool führt auf der Chain selbst mit, wie viel
Gebühren je Liquidität anfallen. Daran sind die Karten aller Chains und DEXe nachgerechnet und berichtigt.
- **Was eine Position wirklich bekommen hat:** Wo der Knoten der Chain den Stand von gestern kennt (Base, OP Mainnet,
  Unichain, Avalanche, Ink, X Layer, Mantle, Arc), zeigt die Zeile „Gebühren“ bzw. „Ohne Staken“ genau das, was eine Position in
  der Range seit gestern verdient hat. Vorher teilte die App die Gebühren des Tages durch die Liquidität von diesem
  Augenblick. Bei der Prüfung am 23.12.2026 lagen danach 87 von 90 Pools höchstens ein Viertel neben den Büchern, der
  mittlere genau darauf.
- **Ausreißer zählen nicht mit:** Reißt ein einzelner Tausch den Preis kurz weit weg und der nächste holt ihn zurück, wächst
  der Zähler des Pools, deine Position bekommt davon aber nichts (in 3 von 107 geprüften Pools waren das 87 bis 97 % des
  Tages). Die App zieht ab, was der Pool jenseits von etwa ±10 % gezählt hat. Lässt sich das nicht lesen, gilt der
  Zähler nur bis zum Dreifachen der Gebühren des Tages.
- **Andere Chains und Solana** (Ethereum, BNB Chain, Arbitrum, Polygon, HyperEVM, Robinhood Chain, Orca, Raydium): Deren Knoten
  haben den Stand von gestern nicht. Dort rechnet die App beim ersten Ansehen mit dem Umsatz der letzten 24 Stunden, dem
  Gebührensatz und dem Anteil, den der Pool seinen Positionen lässt (beides vom Pool gelesen). Sie merkt sich dabei den
  Zähler des Pools: Siehst du dir denselben Pool am nächsten Tag wieder an, steht auch dort die genaue Zahl.
- **Aero:** „Gestakt“ rechnet mit der Liquidität, die im Lauf der letzten 24 Stunden am Preis lag. Große Anleger verschieben ihre
  Ranges dort ständig, und ein einzelner Augenblick lag oft weit daneben. Bei Blackhole trifft der Augenblick besser
  (nachgemessen), dort bleibt es dabei.
- **HyperSwap** zeigte weniger als die Hälfte der Gebühren, weil die Quelle dort falsch zählt.
- **Was niemand wissen kann:** Alle Zahlen sagen, was gestern war. Wie viel morgen gehandelt wird, steht nirgends; bei Uniswap
  liegt der nächste Tag im Mittel etwa 40 % darüber oder darunter.

**Neu in 1.66.1: Die App prüft die APR nach.** Die Listen der Quellen sind bis zu einem Tag alt, und bei manchen Pools
stimmen TVL oder Volumen darin nicht. Unter den Meteora-Pools mit der höchsten APR war das am 23.12.2026 oft so: Bei 42 der
ersten 100 fehlte mehr als die Hälfte des Geldes. Es gibt auch das Gegenteil: Bei Uniswap V3 auf Avalanche zählt DefiLlama
meist mehr als das Doppelte, die echte APR ist dort höher.
- **Zwei unabhängige Zahlen je Karte:** An der Chain liest die App, wie viel jetzt im Pool liegt (bei Uniswap V4 nennt das
  DexScreener, denn dort liegt das Geld aller Pools zusammen), und bei DexScreener, wie viel in den letzten 24 Stunden bis jetzt gehandelt wurde. Weicht
  die Quelle deutlich ab, rechnen APR, „APR je Range“, TVL, Volumen und „Tag je 1.000 $“ mit den nachgeprüften Zahlen. Auf
  der Karte steht dann „Nachgeprüft: …“ und was die Quelle nennt. Geprüft werden die Karten, die du ansiehst; die Liste
  ordnet sich danach neu. Die Mittel über 7 und 30 Tage bleiben die der Quelle.
- **Rewards kommen von der Chain,** sobald die App den Gauge oder die Farm dort gelesen hat. DefiLlama hält die Zahlen
  kleiner Pools oft tagelang fest und hat einzelne falsch. Bei **Pharaoh und Ramses** stimmten dort weder Rewards noch
  Gebühren (WAVAX/USDC 316 % statt 64 %, SAVAX/WAVAX 42 % statt 0,7 %): Die App rechnet sie jetzt ganz selbst, mit der
  Rate des Gauges und dem Teil der Gebühren, den der Pool den Positionen lässt (bei vielen 0 %). Ein Mittel über 30 Tage
  gibt es für sie nicht.
- **„Fast leer“:** Ist das Geld abgezogen und der Handel weg, ist die APR durchgestrichen und der Pool steht am Ende der
  Liste. Beim Anlegen steht der Hinweis noch einmal. Der Pool-Wechsler zieht in solche Pools nicht um, auch nicht in Pools,
  die nachgeprüft nicht mehr besser sind.
- **Orca und Raydium zeigen jetzt nur den Teil der Gebühren, den du bekommst.** DefiLlama zählt dort die ganze
  Tauschgebühr, Orca behält davon 13 % und Raydium 16 %. Die APR dieser Pools ist deshalb etwas niedriger als bisher.
- **Uniswap-V4-Pools, die es nur mit Hook gibt,** verschwinden aus der Liste, sobald die App das gesehen hat, wenn die Quelle nicht
  nennt, welcher Hook es ist (ab 1.66.3 stehen die mit bekanntem Hook als eigener Eintrag da).
- **Preis im Pool gegen den Marktpreis:** In fast leeren Pools handelt kaum jemand, ihr Preis kann weit neben dem Markt
  liegen; wer dort einzahlt, verliert die Differenz an den nächsten Händler. Die App vergleicht vor dem Anlegen und warnt ab
  2 % (dazu die Gebühr des Pools). Auf Solana braucht es dann ein zweites Tippen auf „Anlegen“.
- **„Meteora antwortet gerade nicht.“ beim Anlegen** ist behoben: Die App fragte Jupiter nach dem Pool, und Jupiter kennt
  durch manche Pools nur in einer Richtung einen Weg. Jetzt findet sie den Pool über Bin-Schritt und Gebühr direkt auf der
  Chain.

**Neu in 1.60.0:**
- **Pools, die bisher ganz fehlten.** DefiLlama führt manche DEXe auf einzelnen Chains gar nicht oder kaum. Der
  Pool-Finder liest deshalb bei **GeckoTerminal** die Seiten dieser DEXe (die Pools mit dem größten Volumen):
  PancakeSwap V3 auf BNB Chain auch ohne CAKE-Farm, Ramses und PancakeSwap auf der Robinhood Chain, Uniswap auf
  Unichain, Uniswap V4 auf Ink und X Layer, QuickSwap und SushiSwap auf Polygon. Das sind 15 Abfragen mit Pausen, also
  knapp eine Minute; die Liste steht vorher schon da und wächst dann. Beim Test am 22.12.2026 kamen gut 100 Pools dazu.
  Uniswap-V4-Pools nur ohne Hook (an der Chain gelesen; seit 1.66.3 auch mit Hook, siehe oben).
- **Gebühren-Pools von Thena und KittenSwap:** Pools ohne Farm, in denen die Handelsgebühren an die Liquidität gehen
  (z. B. BTCB/WBNB, WHYPE/USDC). Der Bot verwaltet sie jetzt auch; die Karte zeigt „Gebühren-Pool“.
- **Fables: was ungestakte Positionen verdienen.** Bisher zeigte die Karte nur die FABLES fürs Staken. Jetzt steht in „APR
  je Range“ auch die Zeile **„Ohne Staken“** mit den Handelsgebühren, und Fables-Pools ohne FABLES kommen dazu (am
  22.12.2026 42 statt 22 Pools). Das lohnt den Vergleich: An dem Tag brachten die Gebühren bei ±1,5 % in mehreren großen
  Pools mehr als die FABLES (z. B. USDG/cbBTC rund 370 % gegen 63 %). Gerechnet mit dem Volumen von DexScreener, der Gebühr
  der letzten Stunden und der Liquidität am Preis, abzüglich 10 % Claim-Gebühr.
- **Ehrlichere Gebühren-APR:** Uniswap, PancakeSwap, SushiSwap und andere behalten einen Teil jeder Gebühr für das
  Protokoll (Uniswap V3 z. B. ein Viertel bis 0,05 % und ein Sechstel darüber, auf Avalanche und Unichain nichts). Bei Pools, von denen die Quelle nur das
  Volumen nennt (GeckoTerminal, DexScreener), zieht die App diesen Anteil jetzt ab; vorher stand dort zu viel. Bei
  DefiLlama ist er schon abgezogen.
- **Weniger Platz für die Bedienung:** Pools, Vaults und ETF haben denselben kurzen Kopf. Was man selten braucht
  (Zeitraum der APR, Mindest-TVL, weitere Sortierungen, bei ETF der Emittent), steht hinter dem **Filter-Knopf** neben der
  Suche. Was dort gesetzt ist, zeigt ein Chip; Antippen entfernt ihn. Der Pfeil-Knopf neben der Sortierung dreht die
  Reihenfolge um. Unter „APR je Range“ steht nur noch der wichtigste Satz, der Rest klappt auf.
- **Nicht aufgenommen:** Uniswap-V4-Pools mit Hook (seit 1.66.3 doch, siehe oben) und Trader Joe (am 22.12.2026 27 Pools mit 3,7 Mio. $ TVL, ein ganz anderes Modell).

**Neu in 1.59.0: alle Kampagnen-Pools von Merkl.** Ob ein Uniswap-V4-Pool einen Hook hat, fragte die App bisher bei
KyberSwap nach; ohne dessen Antwort fielen solche Pools aus der Liste. Jetzt liest sie es direkt an der Chain. Am
22.12.2026 kamen so alle 30 laufenden Kampagnen an, davon 16 auf der Robinhood Chain (bezahlt in USDG, viele nur für
ein bis zwei Wochen). Das Abzeichen nennt jetzt auch den Token, in dem Merkl zahlt. Kampagnen, für die man eine
Position erst bei einem Vertrag anmelden muss („Subscribed“), zeigt die App nicht: Der Bot meldet nichts an und
bekäme dort keine Rewards.

**Neu in 1.44.0: alle Farmen der kleineren DEXe.** DefiLlama führt von vielen DEXen nur einen Teil der Pools mit
Rewards (am 19.12.2026 z. B. Supernova 5 von 52 Farmen, Blackhole 13 von 58, Thena 9 von 96, KittenSwap 4 von 65). Der
Pool-Finder liest diese DEXe deshalb wie Aero und die CAKE-Farmen direkt von der Chain (Quelle „Chain“):
- **Supernova, Blackhole, Thena, KittenSwap** (Algebra-Farmen): alle Pools aus der Liste des Gauge-Managers bzw. Voters,
  die zur Factory des DEX gehören und deren Plugin eine laufende Farm hat; Rewards aus der Rate der Farm (mit dem
  Bonus-Token, solange ihr Vorrat reicht), geteilt mit der Liquidität in der Farm am Preis. Die Gebühren gehen bei den
  meisten dieser Pools an die Voter (die Tabelle zeigt dann nur die Rewards), sonst bleibt der Anteil der LPs.
- **Hybra:** alle Pools der Factory mit Gauge (Rate am Pool, HYBR zu 80 % wie beim Einlösen der rHYBR).
- **Pharaoh und Ramses:** alle Pools des Voters; der Gauge zahlt seine Rate dieser Woche jeder Position in der Range.
Gezeigt werden alle Farmen ab 100 $ TVL. Preise kommen aus den Pools selbst, für dünne Pools aus dem Preis-Orakel der
Wallet (Uniswap und die anderen DEXe der Chain). Ein Eintrag von DefiLlama für denselben Pool bekommt die Zahlen der
Chain dazu (zugeordnet über die Adresse, den Tick-Abstand oder ein ähnliches TVL). Unter „Finden“ → „DEXe“ zeigen Supernova,
Blackhole, Thena und KittenSwap eine Karte ihrer Farmen mit den drei besten Pools.

**Nachgerechnet am 20.12.2026 (nur lesen):** Die Pools jeder Chain-Quelle wurden mit DefiLlama verglichen.
- **Aero:** 140 Pools auf Base und der Robinhood Chain.
  - TVL: Median 1,00.
  - Rewards: Median 0,96. Die App liegt etwa 4 % darunter, weil sie die Rate aus einem anderen Zeitfenster misst; der
    AERO-Preis weicht 0,6 % von DexScreener ab.
  - Gebühren: niedriger als bei DefiLlama, und das ist richtig so. Gestakte Liquidität gibt ihre Gebühren an die Voter
    ab, DefiLlama zählt sie trotzdem.
  - Wo der TVL stark abweicht (z. B. AERO/cbBTC CL200: Chain 2,06 Mio. $, DefiLlama 0,31 Mio. $), sind die Rewards in
    Dollar gleich: DefiLlama hatte einen älteren TVL.
- **Thena, KittenSwap, Hybra, Blackhole:** stimmen mit DefiLlama (Median 1,01).
- **Pharaoh und Ramses:** Die App liest die Rate dieser Woche am Gauge, wie der Vertrag sie zahlt: nur PHAR bzw. RAM,
  alle anderen eingetragenen Reward-Token haben Rate 0. DefiLlama weicht dort bis zum Dreifachen in beide Richtungen
  ab.
- **„APR je Range“:** Die Rechnung ist gegen den Vertrag geprüft. Die Rewards einer Sekunde verteilen sich auf die
  gestakte Liquidität am Preis. Eine neue Position mit Betrag B bekommt deshalb Rewards im Jahr ÷ (Wert der gestakten
  Liquidität über ihre Breite + B), solange der Preis in ihrer Range bleibt. Bei den Gebühren ist es dasselbe mit der
  ganzen Liquidität, abzüglich des Anteils für ungestakte Positionen.

**Neu in 1.35.0:** Jede Pool-Karte zeigt „APR je Range“ wie die Karten von Aero, auch bei Uniswap V3 und V4,
SushiSwap, PancakeSwap ohne Farm, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, Ramses, Fluxion, Project X und
HyperSwap. Für die Karten auf dem Bildschirm liest die App im Hintergrund Preis, Tick-Abstand und die Liquidität am
Preis von der Chain (solange das läuft, steht „liest die Liquidität am Preis …“ da). Die Zeile **„Gebühren“** teilt die
Gebühren der letzten 24 Stunden (wie „Gebühren/Tag“) mit der Liquidität, die bei dieser Breite mitverdient; zählt die
Quelle Rewards, kommt eine Zeile **„Rewards (PHAR)“** bzw. **„In der Farm (BLACK/THE)“** dazu (auf die Liquidität am
Preis verteilt, geschätzt) und **„Zusammen“**. „Im Bot anlegen“ nennt dann die erwartete APR für die gewählte Range.
Ausgenommen: Aero/up. ohne Daten der Chain. „Gebühren/Tag“ zählt bei Pools ohne Gebühren-APR in der Quelle (Thena)
die Rewards nicht mehr als Gebühren.

**Neu in 1.49.0 (Solana):** Auch die Pools von **Orca, Raydium und Meteora** zeigen „APR je Range“, ohne dass eine
Solana-Wallet eingerichtet sein muss. Orca und Raydium rechnen mit Ticks wie Uniswap. Meteora verteilt eine Position auf
**Bins**: Die Zeile **„Bins“** zeigt, wie viele der Bot für die Breite anlegt (mindestens einen je Seite, höchstens 69
zusammen; bei einem Bin-Schritt von 4 % sind ±0,5 % und ±3,5 % deshalb beide 3 Bins), und die APR gilt für genau diese.
Als Liquidität am Preis zählt bei Meteora der Median der fünf Bins um den Preis (ein einzelner Bin kann fast leer oder
sehr voll sein). DefiLlama nennt keine Pool-Adresse: Raydiums Pool findet die App über die Gebühr, Orcas über das TVL
(höchstens Faktor 4 daneben, sonst keine Tabelle), Meteoras Paar über Bin-Schritt und Gebühr an der Adresse, die das
Programm solchen Paaren gibt (sonst über Jupiter). „Im Bot anlegen“ nennt die erwartete APR der gewählten Range.

**Logos (1.35.0):** Die Logos von up., Ramses, Fluxion, Project X, HyperSwap, Fables, Orca und Raydium, der Chains
X Layer, HyperEVM und Solana und der Reward-Token UP, RAM und FABLES sind jetzt in der App eingebaut. Vorher kamen sie
erst aus dem Netz und blieben grau, wenn das scheiterte.

**Neu in 1.33.0:** Die CAKE-Farmen sind so ausführlich wie die Pools von Aero. DefiLlama führt PancakeSwap V3 auf der
BNB Chain nicht; deshalb fragt der Pool-Finder nach dem Lesen der Chain **DexScreener** nach dem Volumen der letzten
24 Stunden (zwei Abfragen für alle 54 Farmen). Daraus kommen Volumen, Gebühren/Tag, Volumen/TVL, die Gebühren-APR und
die Zeile „Gebühren“ in „APR je Range“, dazu eine Zeile **„Zusammen“** (CAKE in der Farm und die Gebühren). Die
Gebühren sind **netto**: PancakeSwap behält von jeder Gebühr einen Teil für das Protokoll (am 18.12.2026 34 % bei
0,05 %, 33 % bei 0,01 %, 32 % bei 0,25 % und 1 %); die App liest den Anteil an jedem Pool (`slot0`) und rechnet mit
dem Rest. Die Gebührenpille zeigt die Stufe („0,05 %“) statt des Tick-Spacings, und der Hinweis „Besserer Pool“ findet
die Farm einer PancakeSwap-Position.

**Neu in 1.31.0:** Die **CAKE-Farmen** von PancakeSwap auf der BNB Chain kommen aus dem MasterChef (Quelle „Chain“,
54 Farmen am 18.12.2026), mit „APR je Range“ wie bei Aero. Anders als bei Aero behält eine Position in der Farm ihre
Gebühren: Die Tabelle zeigt „In der Farm (CAKE)“ mit CAKE und Gebühren und „Gebühren“ ohne Farm (ohne veCAKE-Boost
gerechnet). Mehr unter „CAKE-Farm“ im Abschnitt PancakeSwap V3.

**Neu in 1.24.0:** Pools von Fluxion auf Mantle (21 am 17.12.2026), mit „Im Bot anlegen“.

**Neu in 1.23.0 (Solana):** Unter „Chain“ gibt es **Solana**: die Whirlpools von **Orca** und die konzentrierten
Pools von **Raydium** (CLMM) aus DefiLlama, beim Test am 17.12.2026 gut 1.300 Pools, darunter die xStocks (QQQx,
SPYx, GLDx) und Gold (XAUt0, PAXG, VNXAU) in den Gruppen ETFs und Edelmetalle (erkannt an ihrer Solana-Adresse aus
dem ETF-Katalog). „Im Bot anlegen“ öffnet die Pools des Paars bei Orca bzw. Raydium mit „Anlegen“ (siehe
„Solana-Positionen“); dafür braucht es die Solana-Wallet. Raydiums klassische Pools fehlen: Dort kann die App keine
Position verwalten. Ab 1.48.0 stehen auch die Pools von **Meteora** (DLMM) im Finder, mit „Im Bot anlegen“.

**Neu in 1.18.0 (alle Pools mit Gauge, APR je Range):**

- **Fünfte Quelle „Chain“:** Die App liest alle Pools mit Gauge von **Aero** (Base, Arbitrum, Ethereum, OP Mainnet,
  Ink, Robinhood Chain, Arc) und von **up.** (Robinhood Chain) direkt von der Chain: Pools, Gauges, Guthaben,
  AERO bzw. UP des letzten Tages und Gebühren des letzten Tages (beim Test am 16.12.2026 315 Pools in gut 8 s, beim
  ersten Lesen etwa 95 Anfragen über Multicall3, danach knapp 60). DefiLlama führt Aero-Pools erst ab 10 Tsd. $ TVL (von etwa 1.300 Pools nur 287)
  und up. gar nicht; deshalb fehlten viele Pools, die auf aero.xyz stehen. Die Preise kommen aus den Pools selbst,
  ausgehend von den Stablecoins der Chain.
- **APR je Range** an jedem Pool mit Gauge: eine Tabelle für eine neue Position von 1.000 $ mit ±0,5 %, ±1,5 %,
  ±3,5 % und ±10 %, gestakt (AERO bzw. UP) und ohne Staken (Gebühren). Darunter steht, was **aero.xyz** zeigt.
  **Warum aero.xyz so viel höhere APR zeigt:** aero.xyz teilt die Rewards eines Jahres durch den Wert der gestakten
  Liquidität in **einer** Tick-Spanne um den Preis (die engste mögliche Range). So viel bekommt nur eine Position, die
  genau so eng ist, und nur solange der Preis in dieser Spanne bleibt (oft Minuten). Eine Position mit ±1,5 % teilt
  die Rewards mit allen gestakten Positionen über die ganze Breite, deshalb weniger. DefiLlama teilt durch den ganzen
  TVL des Pools (auch Liquidität weit weg vom Preis) und zeigt deshalb weniger, als eine Position am Preis bekommt.
  Die Tabelle rechnet ehrlich: Anteil der neuen Position an der Liquidität ihrer Range (die eigene zählt mit), Ertrag
  und Liquidität von jetzt. Sie gilt nur, solange der Preis in der Range bleibt.
- **„Im Bot anlegen“** zeigt die erwartete APR für den gewählten Betrag, die Range und „Staken“ (gleiche Rechnung).
- **Edelmetalle vollständiger:** Mit der neuen Quelle stehen auch die Gold-Pools von up. und kleine Aero-Pools in der
  Gruppe (beim Test 60 Pools mit Gold- und Silber-Token, die der Bot verwalten kann: Ethereum, Base, BNB Chain,
  Robinhood Chain, Arbitrum, Avalanche). Nicht dabei sind Pools, die der Bot nicht verwalten kann (Curve, Uniswap V2,
  Metric …; Uniswap V4 mit Hook seit 1.66.3; Ramses V3 kann der Bot seit 1.21.0).

**Neu in 1.20.0:** Alle Pools der Token des ETF-Katalogs, die der Bot verwalten kann (211 am 17.12.2026, auch
Uniswap V4 ohne Hook-Rechte), mit den Zahlen von **DexScreener** (Quelle „DexScreener“ an der Karte). Damit stehen
jetzt z. B. PAXG/XAUt und XAUt/USDT (Uniswap V4, Ethereum), SPY/USDG (Uniswap V4, Robinhood Chain) und die kleinen
PancakeSwap-Pools mit XAUt auf BNB Chain in den Gruppen Edelmetalle, ETFs und Rohstoffe. Siehe „ETF & Aktien“ unten.

**Neu in 1.16.0:** Gruppen **Edelmetalle**, **Rohstoffe** und **ETFs** neben BTC, ETH, XRP und Stables. Ein Pool
kommt hinein, wenn einer seiner Token im Katalog des ETF-Reiters steht, erkannt an der Adresse, nie am Namen. Dazu
nimmt der Finder die liquidesten Pools dieser Token von GeckoTerminal auf (z. B. XAUt/USDT auf PancakeSwap, PAXG/XAUt
auf Uniswap, GLD/USDG und USO/USDG auf der Robinhood Chain), soweit der Bot sie verwalten kann.

**Neu in 1.15.2 (APR korrigiert):**

- **KyberSwap Earn:** KyberSwaps eigene APR ist bei jungen oder kleinen Pools, vor allem bei Uniswap V4, oft ein
  Vielfaches dessen, was die Gebühren bezahlen (gemessen: das 6- bis 600-Fache). Die App rechnet die Gebühren-APR
  jetzt aus den Gebühren eines Tages (Gebühren × 365 / TVL) und für 7 Tage aus dem Volumen der Woche und nimmt den
  kleineren Wert. Beispiel: Ein Pool mit 12 Tsd. $ TVL und 20 $ Gebühren am Tag hat etwa 60 % APR, nicht 24.480 %.
- **Verzerrter 30-Tage-Schnitt:** DefiLlama rechnet den Schnitt über alle Tage gleich, auch über Tage mit fast
  leerem Pool und über Rewards, die längst beendet sind. Liegt der Schnitt mehr als doppelt so hoch wie die APR der
  letzten Tage (und mindestens 10 Punkte darüber), zählt er nicht: Die Karte zeigt ihn durchgestrichen, und „APR über
  30 T“, „Ø 30 Tage“ als Sortierung und „je 1.000 $ am Tag“ nehmen die APR der letzten 7 Tage bzw. von heute. Die
  Karte nennt dann den Zeitraum (z. B. „APR 7 T“). Beispiel: Blackhole AUSD/USDC zeigte 15.787 % (Schnitt), heute
  zahlt der Pool knapp 3 % (blackhole.xyz zeigt 2,5 %).
- **Aero geprüft:** Die Reward-APR der Aero-Pools auf Base stimmt mit der Messung an der Chain überein (AERO der
  letzten 24 h laut Voter, Preis, TVL des Pools). Unterschiede bis etwa ein Viertel kommen vom TVL, den DefiLlama zu
  einem anderen Zeitpunkt liest.

**Neu in 1.14.1:**

- **Logos der Vault-Protokolle eingebaut** (Aave, Compound, Fluid, Morpho, Euler, Yearn, Spark, Pendle und die
  übrigen der Liste) und die von DefiLlama und LlamaSwap: kein grauer Platzhalter mehr, bis das Logo aus dem Netz da
  ist.
- **Auswahl-Chips** laufen bis zum Rand der Karte und blenden dort aus, statt mitten in der Karte abgeschnitten zu
  werden: Man sieht, dass die Reihe zur Seite weitergeht.
- **DEX-Kacheln:** Die Zahl der eigenen Positionen steht rechts in der Kachel statt über dem Logo, lange Namen wie
  „PancakeSwap V3“ haben mehr Platz.
- **Vault-Finder ohne Mindest-TVL** als Standard (vorher 1 Mio. $), wie bei den Pools.

**Neu in 1.14.0:**

- **Aussehen wie bei KyberSwap Earn:** Jeder Pool ist eine Karte mit den Logos der Token und der Chain, Paar und
  Gebührenstufe, DEX und Chain, rechts groß die APR. Darunter ein Balken mit der Aufteilung in Gebühren und Rewards,
  die Zahlen in einem Raster (TVL, Volumen 24 h, Ertrag je 1.000 $ am Tag, Ø 30 Tage, Gebühren des Pools je Tag,
  Volumen/TVL), die Abzeichen und die Knöpfe „Im Bot anlegen“, „Zum Pool“, Verlauf und Favorit (Stern). Lange
  Paarnamen brechen um statt abgeschnitten zu werden. Chain und Protokoll stehen als Auswahl mit Logo über der Liste,
  die Auswahl-Chips haben Symbole. Die Vaults sehen genauso aus.
- **Logos aller DEXe in der App:** QuickSwap, Camelot, Pharaoh, Blackhole und Thena kamen bisher erst aus dem Netz
  (bis dahin ein Platzhalter). Jetzt sind sie eingebaut, ebenso die Logos der Reward-Token PHAR, BLACK und THE.
- **Kein Mindest-TVL mehr:** Vorher zeigte der Finder erst Pools ab 50 Tsd. $ (zuletzt 10 Tsd. $). Jetzt steht er
  auf „alle“. Im Filter neben der Suche lässt sich weiter eine Grenze wählen.
- **Sortierrichtung:** Der Pfeil-Knopf neben der Sortierung dreht die Reihenfolge um,
  z. B. APR von hoch nach niedrig oder von niedrig nach hoch. Ein zweites Tippen auf die gewählte Sortierung tut
  dasselbe, der Pfeil daneben zeigt die Richtung.

- **Vier Quellen:** DefiLlama, **KyberSwap Earn** (auch kleine, junge Pools mit sehr hoher APR), **Merkl**
  (Reward-Kampagnen auf Uniswap, PancakeSwap und SushiSwap, ab 1.59.0 auch HyperSwap, Project X, Pharaoh, Fluxion und
  QuickSwap; die Rewards bekommt eine Position in der Wallet, solange der Preis in ihrer Range ist, abholen auf der
  Übersicht oder mit dem Ernte-Bot) und **GeckoTerminal** (Trend-Pools, ab 1.60.0 auch die Seiten der DEXe, die
  DefiLlama nicht führt). Nennt eine Quelle die
  Adresse des Pools, legt „Im Bot anlegen“ die Position genau in diesem Pool an (gegen die Factory des DEX geprüft,
  Uniswap V4 mit Hook erst ab 1.66.3).
- **Nur Pools, in die der Bot einzahlen kann** (der Schalter „Bot-fähig“ entfällt). Gebühren über 3 % und APR über
  100.000 % werden nicht gezeigt.
- **Gambles:** Pools ab 300 % APR, meist mit neuen Token. Sehr hohes Risiko. Vor dem Anlegen prüft die App unbekannte
  Token bei **GoPlus**: Steuern und andere Fallen werden genannt, einen Honeypot (lässt sich nicht verkaufen) oder
  eine Verkaufssteuer ab 50 % lehnt sie ab.
- **Sortierung** sichtbar über der Liste: Empfohlen, APR, TVL, Volumen, Gebühren je Tag; ein zweites Tippen dreht
  die Reihenfolge um. Unter der Liste steht, wie viele Pools jede Quelle geliefert hat.

Die vier Quellen, „Nur Pools, in die der Bot einzahlen kann“, Gambles und die GoPlus-Prüfung kamen ebenfalls mit
1.14.0 (sie waren für 1.13.0 vorbereitet, aber erst jetzt in einem Release).

**„Finden“ → „Pools“** zeigt die Pools mit der höchsten APR auf **allen EVM-Chains** (Base, Arbitrum, Ethereum,
OP Mainnet, BNB Chain, Polygon, Avalanche, Linea …) und bei allen großen DEXen (Aero, Uniswap, PancakeSwap, Curve,
Balancer, Camelot …):

- **Quelle:** die Pool-Liste von DefiLlama. Die App lädt sie **bei jedem Start** und wenn du sie nach mindestens
  5 Minuten wieder öffnest, und jederzeit mit **„Aktualisieren“**. Wenn Android den Bot nur kurz im Hintergrund
  weckt, lädt sie nichts.
- **Neu in 1.4.0:** Die App behält jetzt auch die Pools, die DefiLlama als „Ausreißer“ markiert. Darunter waren die
  größten und besten Pools (zum Beispiel WETH/USDC auf Aero), deshalb fehlten vorher Pools mit mehr APR. Pools auf
  OP Mainnet fehlten ganz, weil DefiLlama die Chain umbenannt hat. Ab 10 Tsd. $ TVL kam alles in die Liste (ab 1.14.0
  ab 1 Tsd. $; DefiLlama selbst führt kaum kleinere Pools).
- **Auswahl wie bei KyberSwap** (ab 1.8.0), oben als Chips, ein zweites Tippen zeigt wieder alle:
  **Hervorgehoben** (ab 1 Mio. $ TVL, Ø-APR ab 15 %, echter Handel), **Hohe APR** (ab 50 %), **Solide Erträge**
  (mindestens 30 Tage Daten, Ø-APR ab 8 % ohne Ausreißer), **Geringe Schwankung** (die APR ändert sich von Tag zu
  Tag kaum), **Farming** (zahlt Rewards zusätzlich zu den Gebühren) und **Favoriten** (der Stern an jedem Pool,
  bleibt auf dem Handy gespeichert).
- **APR über** 24 h, 7 Tage oder 30 Tage (ab 1.8.0); die Liste zeigt dann diese APR und „je 1.000 $ ≈ x $/Tag“.
- **Suche** nach Token, Token-Adresse (ab 1.8.0), DEX oder Chain (z. B. „EURC“, „cbBTC“, „Uniswap“, „0x833589…“),
  **Gruppen** Alle, Krypto, Stables, Aktien, Edelmetalle, Rohstoffe, Körbe und ETFs, **Chain** und **Protokoll** direkt
  sichtbar, im Filter neben der Suche Mindest-TVL (ab 1.14.0 standardmäßig „alle“, wählbar bis ab 10 Mio. $), **Sortierung**: „Empfohlen“ (APR mal
  TVL, Standard), APR, **Ø 30 Tage** (beständige Pools statt kurzer Spitzen), Gebühren-APR, Gebühren in $ je Tag,
  TVL oder Volumen, und die **Reihenfolge** (hoch → niedrig oder niedrig → hoch).
- **Jeder Pool:** Logos der Token mit Chain, Paar, DEX und Chain mit Logo, Gebührenstufe, APR, Ø 30 Tage (oder „erst
  N T Daten“ bei neuen Pools), TVL, Volumen 24 h, Ertrag je 1.000 $ am Tag, Aufteilung in Gebühren und Rewards, die
  passenden Auswahl-Abzeichen und die Quelle. **„gerade hoch“** heißt: die APR liegt gerade weit über dem 30-Tage-Schnitt.
  **„Bot-fähig“** heißt: ein Pool von Aero (Slipstream, aero.xyz), Uniswap V3, Uniswap V4 (ab 1.9.0, mit Hook ab 1.66.3),
  PancakeSwap V3 (ab 1.7.0), SushiSwap V3 (ab 1.8.0), Camelot V3 (ab 1.11.0), Pharaoh V3 (ab 1.12.0), Blackhole CLMM oder
  Thena Integral (ab 1.13.0; bei Thena ab 1.60.0 auch die Gebühren-Pools ohne Farm) auf einer Chain der App (dazu
  die DEXe, die später kamen, siehe ihre Abschnitte; QuickSwap V3 kommt ab 1.60.0 über GeckoTerminal). Alte Aerodrome- und
  Velodrome-Pools laufen über andere Verträge und sind nicht Bot-fähig. V4-Pools mit Hook
  kommen aus der eigenen Liste der App mit den Zahlen von DexScreener, denn DefiLlama nennt weder die Adresse des Pools noch den
  Hook (siehe Uniswap V4).
- **„Im Bot anlegen“** (ab 1.7.0, an jedem Bot-fähigen Pool): Die App liest den Pool und dein Guthaben der beiden
  Token. Du trägst ein, wie viel du einsetzen willst (ein Token reicht, „Max“ nimmt alles; ist einer der Token WETH,
  zählt auch ETH mit und wird vorher umgewandelt), wählst die Range (±0,5 bis ±10 % oder eigene) und bei Aero, ob
  gestakt wird (bei Blackhole und Thena: ob die Position in die Farm kommt). „Weiter“ zeigt alles: Range in Preisen, den Tausch ins Verhältnis mit Mindestbetrag, das höchste
  Gas. Nach **„Jetzt anlegen“** und Fingerabdruck/PIN gibt die App genau die nötigen Beträge frei, tauscht im selben
  Pool, legt die Position an (mit Mindestmengen gegen Preissprünge) und stakt sie. Danach steht sie im Bot und der
  Dialog „Neue Position“ fragt nach dem Modus. Bricht ein Schritt ab, bleiben die Token im Wallet.
  **Zu dünne Pools** (ab 1.10.0): Würde der Tausch ins Verhältnis den Preis im Pool aus der Range schieben, oder käme
  weniger als 90 % des Betrags in die Position (weil schon ein kleiner Tausch den Preis stark bewegt), lehnt die App
  ab und sagt, was hilft (weniger einsetzen, breitere Range, beide Token mitbringen, größerer Pool). Ab 1 %
  Preiswirkung steht eine Warnung in der Zusammenfassung.
  **Mit einem anderen Token bezahlen** (ab 1.8.0): Unter dem Abschnitt dieses Namens wählst du einen Token der
  Wallet, der nicht im Pool ist (z. B. USDT für einen WETH/USDC-Pool). Die App tauscht ihn zuerst (über KyberSwap oder
  einen Pool) in einen der beiden Pool-Token und legt dann die Position mit allem an, was du eingetragen hast.
- **Hinweis „Besserer Pool“** (ab 1.7.0, ab 1.61.0 auch an Solana-Positionen): Zahlt ein anderer Pool derselben zwei Token auf derselben Chain im
  30-Tage-Schnitt deutlich mehr (mindestens ein Viertel und 5 Prozentpunkte, ab 250 Tsd. $ TVL), steht das an der
  Position, mit „Dort anlegen“ und „Im Pool-Finder vergleichen“. Das ist der Schnitt aller Positionen im Pool, nicht
  deine Range. **Ab 1.11.0 auch auf anderen Chains:** Gibt es auf derselben Chain nichts Besseres, aber auf einer
  anderen Chain der App einen Bot-fähigen Pool derselben Werte (WETH zählt wie ETH, USDC.e wie USDC, cbBTC wie WBTC)
  mit mindestens 1,5-fachem 30-Tage-Schnitt und 10 Prozentpunkten mehr (ab 1 Mio. $ TVL), steht er an der Position,
  mit **„Zur Bridge“**, um die Token dorthin zu bringen.
- **„Zum Pool“** (ab 1.10.0) öffnet die Seite **dieses Pools** beim DEX (vorher nur die Startseite). Den Link
  liefert DefiLlama (Details des Pools); für Aero-Pools ohne Link sucht die App die Adresse des Pools auf der Chain
  und öffnet `app.aero.xyz/pools/<chain>-<adresse>`. Seiten von Aero, Uniswap, PancakeSwap, SushiSwap, QuickSwap,
  Camelot, Pharaoh, Blackhole, Thena und DefiLlama öffnen sich im Browser der App (mit der Wallet), andere im Browser des Handys.
- **„Verlauf“** (ab 1.11.0, an jedem Pool und Vault): APY und TVL der letzten 30 Tage, 90 Tage, eines Jahres oder
  seit Beginn, als zwei Kurven (nie zwei Skalen in einem Bild), mit Ø, Spanne und Änderung des TVL. Antippen oder
  darüberwischen zeigt den Wert eines Tages. Die Daten kommen von DefiLlama (`yields.llama.fi/chart`).
- **DefiLlama mit Wallet** (ab 1.11.0): „DefiLlama“ an jedem Pool öffnet dessen Seite auf defillama.com im Browser
  der App, die Karte „DefiLlama“ unter den Pools und Vaults öffnet **Yields** (alle Pools und Vaults mit Filtern) und
  **LlamaSwap** (tauscht über alle Aggregatoren). Beide Seiten bekommen die Wallet der App: Verbinden und jede
  Transaktion bestätigst du wie auf aero.xyz im Dialog der App (Fingerabdruck/PIN).
- Auf der Übersicht steht der beste Pool je Kategorie (Ø 30 Tage, ab 250 Tsd. $ TVL).

Die Gebühren-APR von DefiLlama gilt für eine Position über die ganze Preisspanne; eine enge Range verdient mehr,
solange der Preis drin bleibt (die genaue APR für deine Range zeigt „Range & APR“ bei der Position).

### ETF & Aktien: tokenisierte ETFs, Aktien, Krypto-Körbe, Edelmetalle und Rohstoffe („Finden“ → „ETFs, Aktien“, ab 1.16.0, erweitert in 1.17.0, 1.18.0, 1.20.0, 1.23.0, 1.26.0 und 1.66.0)

Token, die einen ETF, eine Aktie, einen Korb aus Kryptowerten, Gold, Silber oder einen Rohstoff abbilden, auf den Chains
der App und auf Solana.
**Einen MSCI World zum Kaufen gibt es dort nicht:** Ondo hat „URTHon“ (iShares MSCI World) angelegt, aber bis zum 23.12.2026 kein Stück
ausgegeben; Pools mit diesem Namen sind Fälschungen. Am nächsten kommen Vanguard Total World (VTx, gehandelt fast nur auf
Solana) oder Industrieländer ohne USA (MSCI EAFE: IEFAon, EFAon) zusammen mit einem S&P-500-Token; der MSCI World besteht zu
gut 70 % aus US-Aktien. Wer einen Fonds wie diesen über einen Sparplan beim Broker kauft, besitzt echte Fondsanteile; ein
Token ist nur eine Forderung gegen seinen Emittenten.

**Neu in 1.67.0: Sparplan auf ETFs, Aktien, Metalle und Körbe.** Jede Karte, deren Token handelt, hat den Knopf **„Sparplan“**: Er
öffnet das Formular des Sparplan-Bots mit diesem Token auf der Chain, auf der du am meisten Stablecoins hast (sonst dort, wo er am
meisten handelt). Du musst ihn vorher nicht besitzen. Mehr unter „Bots“ → „Sparplan auf ETFs und Aktien“.

**Neu in 1.66.3: Pools zuerst, dazu Körbe auf KI und Quanten, alle Quellen verglichen**

- **„Pools nach APR“ steht jetzt ganz oben:** alle Pools, die Ertrag auf einen ETF, Index oder Korb bringen, der beste zuerst, mit „Im Bot
  anlegen“. Gruppe, Suche und Chain wirken auch auf diese Liste. „mit Stablecoin“ heißt, dass nur eine Seite schwankt; „kleiner Pool“
  und „schwankt stark“ sind Warnungen: Eine hohe APR aus einem Tag hält dort oft nicht.
- **„KI“ und „Quanten“** sind neue Knöpfe über der Liste.
  - **KI:** FRONTIER (Anthropic, SpaceX, Meta, Alphabet, OpenAI; Pool auf Raydium), gAIX (NVIDIA, Microsoft, Tesla und andere; Pool auf der
    Robinhood Chain, am 23.12.2026 erst 1 %, abends 1,3 % je Tausch: der Betreiber ändert es), Reserves Körbe BUILDOUT (KI-Infrastruktur), POWER, PHOTON und ROBOTS auf der BNB Chain, dazu die
    Halbleiter-ETFs SOXX und SMH.
  - **Quanten:** QUANTUM auf Solana (Google, NVIDIA, IBM, IonQ, QUBT und andere, aber auch 34 % Zcash und NEAR). Den ETF von VanEck gibt es nicht als
    Token; Aktien wie IonQ, IBM und Quantum Computing haben eigene Pools.
  - DiversiFi (FRONTIER, QUANTUM) und Goldstein (gAIX) sind kleine, junge Anbieter. Der Inhalt der Körbe ist an der Chain nachgesehen, eine
    Prüfung ihrer Verträge durch Dritte nicht gefunden.
- **Welt:** Auf einen Welt-ETF gibt es weiter nirgends einen Pool mit Ertrag, auf keiner Chain der App. Die Gruppe „Welt“ zeigt deshalb die
  Pools auf den S&P 500: Der MSCI World besteht zu gut 70 % aus US-Aktien.
- **ETF-Pools auf Solana** (Orca, Raydium, Meteora) stehen mit ihren Zahlen in derselben Liste.

- **Jeder Eintrag einzeln geprüft (23.12.2026):** alle Verträge der Listen (1.450 Adressen) und alle 544 Kürzel, die DefiLlama mit Geld in DEXen
  nennt und die der App fehlten, dazu CoinGecko, Jupiter und die Verträge von Coinbase und Robinhood. Tausende weitere Token gibt es nur
  beim Emittenten, oder ihre Pools sind Köder gegen Fantasie-Token: Die bleiben draußen.
- **Neu in der Gruppe „Aktien“:** acht umhüllte xStocks auf Ink (Netflix, Palantir, Tesla, NVIDIA, SpaceX, MicroStrategy, Anthropic, Apple),
  Apple, AMD und Micron auf Ethereum, Pop Mart, Xiaomi, Take-Two, McDonald's, BYD und GigaDevice auf der BNB Chain, Soitec und Technoprobe
  auf Base.
- **Neue Pools bei ETFs, die schon in der Liste standen:** CETES (mexikanische Staatsanleihen) auf Base mit 92 Tsd. $, Tether Gold
  auf Ink, dazu kleinere bei STT, TGLD und AMKT.
- **Neue Pools findet die App jetzt selbst:** Einmal am Tag fragt sie alle ETFs, Metalle und Körbe ab, die noch keinen Pool haben. Bekommt einer
  einen, verschwindet „Noch kein DEX-Pool“, und Kurs und Liquidität stehen da, ohne Update der App.
- **Der echte MSCI-World-Token von Ondo (URTHon)** steht mit dem Hinweis „Noch kein DEX-Pool“ in der Gruppe „Welt“. Drei andere
  Token mit demselben Namen sind Fälschungen, die App zeigt sie nicht.
- **Auxite Gold, Silber, Platin und Palladium** auf Base (Pools auf Aero). In diesen Pools liegt kaum USDC: Kaufen geht, verkaufen nur
  sehr kleine Beträge. Das steht offen auf der Karte.
- **deHYB** (Centrifuge): frei handelbarer Token auf einen Fonds mit US-Hochzinsanleihen von New York Life.

**Neu in 1.66.0 (Aktien, Solana, alle Lücken der Listen):**

- **Gruppe „Aktien“:** 366 tokenisierte Aktien von Robinhood, Backpack, xStocks, bStocks, Coinbase, Ondo und kleineren
  Emittenten und 18 Token auf Firmen **vor dem Börsengang** (PreStocks, Tessera), auf Solana, der Robinhood Chain, BNB
  Chain, Base, X Layer, Ethereum, Mantle, HyperEVM und Arbitrum. Eine Karte je Firma und Emittent, mit allen Chains.
  Verpackte xStocks (wNVDAx auf X Layer) stehen beim xStock derselben Firma. Aufgenommen ist, was
  an einem DEX gehandelt wird (ab 5.000 $ Liquidität, auf Solana ab 1.000 $); die Emittenten bieten Tausende weitere an,
  die es nur bei ihnen selbst gibt. Der Swap findet jeden Token auch über seine Adresse.
- **Solana zählt mit:** Kurs, Liquidität und Volumen auf Solana kommen live von Jupiter, „Solana“ steht in der Auswahl der
  Chains, und Fonds, die es nur dort gibt (etwa die von Backpack), sind dabei. Die Karte zeigt Kurs und Zeichen der
  Chain, auf der am meisten gehandelt wird.
- **Nur echte Pools zählen.** Gegen viele Aktien-Token werden Meme-Coins gehandelt, und in manchen Pools liegt fast nichts
  von der Aktie selbst. Ein Pool zählt deshalb nur gegen einen Token, den die App kennt, und höchstens mit dem Zehnfachen
  dessen, was vom Aktien-Token darin liegt. Beispiel vom 22.12.2026: Der größte Pool von AMC (Robinhood Chain) war einer
  gegen einen Meme-Coin; gezählt werden die 104 Tsd. $ gegen USDG. Auf Chains ohne Aggregator (Robinhood Chain, HyperEVM,
  Mantle, Ink) zählen nur Pools, in denen die App selbst tauschen kann.
- **Bestände auf Base direkt von der Chain:** Was in den Pools auf Base liegt, liest die App aus deren Verträgen, denn
  DexScreener verzählt sich dort oft (Beispiel ADBEc am 22.12.2026: 939 $ laut DexScreener, 210 Tsd. $ im Pool). Antwortet
  Base nicht, gelten die Zahlen von DexScreener.
- **Neue Token von Coinbase findet die App selbst.** Coinbase gibt alle paar Tage neue Aktien- und Fonds-Token auf Base
  aus (Symbol mit „c“ am Ende), schneller als jede Liste. Ihre Adressen folgen aus Coinbases Vertrag und einer laufenden
  Nummer, eine Fälschung kann dort nicht liegen. Einmal am Tag sucht die App nach neuen Nummern und zeigt, was ab 1.000 $
  gehandelt wird. Name und Symbol allein beweisen nichts: Die schreibt jeder in seinen Token.
- **Gehebelte ETFs** (TQQQ, SOXL, SQQQ, KORU, SNXX … als Token, soweit gehandelt), jeder mit dem Hinweis, dass er bei
  schwankenden Kursen über die Zeit Wert verliert. Bis 1.65.0 fehlten fast alle mit Absicht.
- **Im Pool-Finder** stehen die Pools mit Aktien-Token auf Solana und X Layer jetzt unter „Aktien“ statt unter „Krypto“
  (am 22.12.2026 auf Solana 303 Pools mit Aktien und 35 mit Fonds).
- **Auf Hyperliquid** zeigt die Karte jetzt auch Aktien, vorbörsliche Firmen, Währungen und weitere ETFs: 224 Märkte statt
  43 (22.12.2026). Neue Märkte erscheinen ohne Update, nach der Kategorie, die ihr Betreiber angibt.
- **Weiter nicht dabei**, mit Absicht: Fonds nur für zugelassene Anleger (BUIDL, OUSG, USYC …), Chains, die die App nicht
  hat (Sui, Celo, TON, Monad …), Pools von Metric und Fälschungen gleichen Namens.

**Neu in 1.26.0 (Hyperliquid):** Die Karte „Auf Hyperliquid“ zeigt alle Indizes (S&P 500, Nasdaq 100, Russell 2000,
Nikkei, KOSPI …), ETFs (auch gehebelte wie TQQQ), Branchenkörbe, Zinsen, Rohstoffe (Gold, Silber, Öl, Gas, Kupfer …)
und Krypto-Indizes der Börsen auf Hyperliquid (XYZ, Paragon …) und die Token auf HyperCore (XAUt0, wSPYx, wQQQx,
THBILL; SPY/QQQ/GLD/SLV mit Warnung: Herausgeber unbekannt), mit Kurs, 24 h, Volumen, Open Interest und Funding. Es
sind Perps (Derivate mit Hebel); die App handelt sie nicht, „Hyperliquid“ öffnet den Markt im Browser. XAUt0, wSPYx,
wQQQx und THBILL stehen auch mit HyperEVM im Katalog. Im **Pool-Finder** heißen die Gruppen jetzt Krypto (BTC, ETH,
XRP und alle anderen Coins), Stables, **Aktien** (tokenisierte Aktien wie NVDA, AAPL, TSLA, an ihrer Adresse erkannt),
Edelmetalle, Rohstoffe, Krypto-Körbe und ETFs.

**Neu in 1.24.0 (Mantle):** Die Chain **Mantle** mit **Fluxion** (app.fluxion.network, eine Kopie von Uniswap V3 mit
den Stufen 0,05 %, 0,3 % und 1 %). Dort liegen wQQQx/USDC und wSPYx/USDC mit je etwa 105 Tsd. $; die APR war am
17.12.2026 klein (0,3 bis 0,7 %). Der Bot kann dort Positionen anlegen und rebalancen, der Browser der App hat die
Wallet für app.fluxion.network. **Nest CL auf HyperEVM** war damals nicht dabei (Nest gibt alle Gebühren an die
Voter, die NEST kamen über ein nicht dokumentiertes Reward-System); seit 1.36.0 kann der Bot es (siehe „Nest auf
HyperEVM“). Ab 1.25.0 kennt die App HyperEVM mit Project X,
HyperSwap V3 und Ramses V3 (siehe „Weitere Chains“).

**Neu in 1.23.0 (X Layer, Ink, Solana):**

- **Gewrappte xStocks** (wSPYx, wQQQx, wSLVx; „Wrapped … xStock“, eine Adresse auf allen Chains) gehören jetzt zum
  Katalog, beim xStock desselben Fonds. Gehandelt werden sie vor allem auf **X Layer** (der Chain von OKX) in
  Uniswap-V3-Pools: am 17.12.2026 WQQQX/USDC 2,5 Mio. $ (12,4 % APR), USDG/WSPYX 2,2 Mio. $ (6,4 %), dazu Paare mit
  Aktien-Token. Auf **Ink** liegen sie in Uniswap-Pools mit USDG (wQQQx 0,5 Mio. $, wSPYx 0,35 Mio. $ in V4, wSPYx/USDG
  0,05 % in V3). Die App kennt dafür die Chain X Layer und Uniswap V3 und V4 auf Ink und X Layer (Adressen aus
  Uniswaps Liste, an der Chain geprüft); der Bot kann dort Positionen anlegen und rebalancen.
- **Solana im Pool-Finder** (siehe dort): auch die Pools der xStocks bei Orca und Raydium (QQQx/USDC 2,3 Mio. $,
  SPYx/USDC 1,9 Mio. $, GLDx/USDC 0,6 Mio. $ …).
- **Warum so wenige?** Von 480 Token des Katalogs (423 Fonds) haben am 17.12.2026 nur 49 überhaupt einen DEX-Pool bei
  DefiLlama, 36 ab 100 Tsd. $. Je Emittent mit Pool ab 10 Tsd. $: Ondo 4 von 135, Reality 0 von 99, Dinari 5 von 78,
  xStocks 4 von 34, Robinhood 7 von 24, bStocks 1 von 15, Backed 0 von 9. Die meisten Fonds-Token werden beim
  Emittenten zum Fondspreis ausgegeben und zurückgenommen (mit KYC, nicht für US-Personen) und an Börsen wie Kraken,
  Bybit oder Bitget gehandelt; eine DEX-Liquidität gibt es nur, wo ein Market-Maker oder Anreize sie stellen. Für
  Liquiditätsanbieter ist sie riskant: Die Aktie handelt nur zu Börsenzeiten, der Token rund um die Uhr, und
  Kurslücken treffen die Position.

**Neu in 1.20.0 (vollständige Analyse):**

- **Katalog neu: 480 Token** (vorher 437). Die Kategorien von CoinGecko sind unvollständig; deshalb durchsucht der
  Katalog jetzt die **ganze Liste** von CoinGecko (20.782 Coins mit ihren Adressen je Chain) nach den Token der
  Emittenten (xStocks, Ondo, Dinari, bStocks, Reality, Anchored, Backed, Robinhood, Backpack, ST0x), die einen Fonds
  oder ein physisches Metall abbilden. Neu sind unter anderem **Vanguard S&P 500 (VOOx)**, Vanguard Growth (VUGx),
  Vanguard Total International (VXUSx), iShares 0–3 Monate (SGOVx), Halbleiter (SOXXx, SMHx), Südkorea (EWYx),
  Rüstung (ITAx), Öl und Gas (XOPx), **Platin und Palladium** (PPLTx, PALLx, SPPP, GRAMP), Franklin-Gold (FGDLx),
  Junior-Silberminen (SILJ), viele Fonds von Reality auf Arbitrum und die sechs Fonds der Robinhood Chain, die
  CoinGecko noch nicht führt (NASA, DRAM, JEPQ, BND, RVI, WEEK). Dazu Gold-Token außerhalb aller Kategorien:
  **PAXGy** (verzinstes PAXG, Pool mit PAXG 1,86 Mio. $ auf Ethereum) und **XGLD** (Unitas Gold, Pool mit XAUt
  290 Tsd. $ auf BNB Chain).
- **Keine Firmen mehr:** Aktien von Firmen, deren Namen wie Fonds klingen, sind raus (MSCI Inc., Nasdaq Inc.,
  S&P Global, Digital Realty Trust, Vida Global).
- **Alle Pools der ETF-Token:** Für jeden Token holt der Katalog **alle** Pools bei DexScreener (nicht nur den
  größten) und prüft an der Chain, welche der Bot verwalten kann: Factory des DEX, Gebühr, bei Uniswap V4 der Hook
  (bis 1.66.2 nur Hooks ohne Rechte an den Beträgen). Am 17.12.2026: 394 Pools ab 1.000 $, davon **211 für den Bot** (Uniswap V3
  83, **Uniswap V4 79**, PancakeSwap V3 32, Aero 16, up. 1; Robinhood Chain 73, Ethereum 65, BNB Chain 53, Base 17,
  Arbitrum 3), darunter 93 mit Gold- oder Silber-Token. Die App holt für diese Pools beim Laden der Kurse die Zahlen
  von **DexScreener** (Liquidität, Volumen, daraus die Gebühren-APR; 30 Pools je Abfrage, etwa zehn Abfragen), noch
  vor GeckoTerminal. So stehen auch die großen V4-Pools im Pool-Finder und auf den Karten, die GeckoTerminal nicht
  zuordnet: z. B. PAXG/XAUt (Ethereum, 2,2 Mio. $), XAUt/USDT (Ethereum), SPY/USDG (Robinhood Chain), DGLD/USDC.
- **Solana:** Auf der Karte steht, wie viel Liquidität der Token auf Solana hat und an welchen DEXen (Stand des
  Katalogs). Nur 11 Token des Katalogs werden dort gehandelt: Nasdaq xStock (QQQx) 2,3 Mio. $, Tether Gold
  539 Tsd. $, SP500 xStock (SPYx) 367 Tsd. $, VNX Gold, Gold xStock (GLDx), Matrixdock Gold, PAX Gold, TQQQx, USOon,
  SPYon, SLVx. **Ab 1.21.0** hat die App eine Solana-Wallet: **„Auf Solana kaufen“** öffnet den Tausch auf Solana
  mit dem Token als Ziel (siehe „Solana“ unten).
- **Was es nicht gibt (geprüft):** einen MSCI-World-Token mit Handel (siehe oben); europäische ETFs mit Liquidität
  auf den Chains der App; Pools, die der Bot nicht verwalten kann (Uniswap V2, z. B. PAXG/WETH 8,9 Mio. $;
  PancakeSwap V2; Curve; Metric; Uniswap V4 mit Hook-Rechten beim Ein- und Auszahlen; Pools mit mehr als 3 % Gebühr). **Ab 1.21.0** kann der
  Bot **Ramses V3** auf der Robinhood Chain (7 Pools mit ETF-Token, z. B. SPY/USDG 223 Tsd. $, GLD/USDG, QQQ/USDG,
  SGOV/USDG). **Metric** (große Pools: QQQB/USDT 589 Tsd. $ auf BNB Chain, QQQ/USDG 415 Tsd. $ und SPY/USDG
  342 Tsd. $ auf der Robinhood Chain, PAXG/USDC 313 Tsd. $ auf Ethereum) ist kein Pool-Typ, den die App kennt: Die
  Verträge sind nicht veröffentlicht und antworten auf keine der Abfragen von Uniswap V2/V3, Algebra oder Liquidity
  Book. Ohne Quelltext baut die App dafür nichts ein (sie müsste Geld an Verträge geben, deren Verhalten niemand
  prüfen kann). Fonds nur für geprüfte Anleger (BUIDL, OUSG, Spiko …) stehen bewusst nicht im Katalog.

**Neu in 1.18.0:**

- **Alle Token sichtbar:** Der Reiter zeigt jetzt den ganzen Katalog, auch Token ohne Liquidität. Bis 1.17.0 war
  der Chip „Handelbar“ vorgewählt; deshalb sah zum Beispiel die Gruppe **Europa** leer aus. Ein Token ohne DEX-Pool
  auf den Chains der App trägt den Hinweis „Noch kein DEX-Pool …“ und nennt den Emittenten, bei dem er ausgegeben und
  gehandelt wird. Der Chip **„Handelbar“** blendet solche Token aus; die Zeile darüber nennt, wie viele es sind.
- **Europa:** Tokenisierte ETFs auf Europa gibt es nur wenige: sechs von **xStocks** (DAX, MSCI Deutschland,
  Frankreich, Großbritannien, Euro Stoxx 50, FTSE Europe) und neun **UCITS**-Token von **Backed** (u. a. bCSPX =
  iShares Core S&P 500 UCITS, Anleihen in Euro und Dollar). Keiner hat Liquidität an einem DEX auf den Chains der App
  (geprüft am 16.12.2026 an der ganzen Liste von CoinGecko, 20.780 Coins); auf der Robinhood Chain gibt es keinen.
  Gehandelt werden sie vor allem auf Solana und beim Emittenten.

**Neu in 1.17.0:**

- **Pools mit Ertrag:** Jede Karte zeigt die bis zu drei besten Pools des Tokens mit ihrer APR, in die der Bot
  einzahlen kann (ab 10 Tsd. $ TVL, ohne Gambles; die APR kommt aus dem Pool-Finder, Ø 30 Tage, wo es ihn gibt), mit
  **„Im Bot anlegen“** und „Zum Pool“. Ein Paar mit Stablecoin ist markiert. Einzahlen geht auch **nur mit dem
  ETF-Token**: Die App tauscht den passenden Teil in den anderen Token des Pools. Beispiele vom 16.12.2026: SPY/USDG
  auf Aero (Robinhood Chain) gut 80 % (fast nur AERO, gestakt), GLD/USDG und USO/USDG auf Uniswap V3. **Einseitiges
  Staking mit Zins gibt es für ETF- und Gold-Token nicht:** Aave, Morpho (auch für QQQ und SPY auf der Robinhood
  Chain), Fluid und Compound nehmen sie nur als Sicherheit, ohne Zins (DefiLlama).
- Chip **„Mit Ertrag“** (nur Token mit einem solchen Pool) und Sortierung nach **APR**.
- **Krypto-Körbe** (eigene Gruppe und Chip): Index-Token, deren Vertrag den Korb selbst hält. Der Inhalt steht auf der
  Karte, gelesen aus dem Vertrag (Stand des Katalogs), z. B. **LCAP** (CF Large Cap, Base): BTC 39 %, ETH 21 %, XRP
  14 %, HYPE 13 %, SOL 9 %, DOGE 2 %; **CMC20** (CoinMarketCap 20, BNB Chain): BTC 70 %, ETH 13 %, BNB 4,5 %, XRP
  3,7 % …; dazu DPI, BED und MVI von Index Coop. Die Suche findet einen Korb auch über seine Bestandteile („XRP“,
  „HYPE“). Körbe aus Aktien-Token (MAG7, KI-Infrastruktur, Robotik …) stehen unter USA bzw. Branchen.
- **Europa** (eigene Gruppe): ETFs auf Europa (DAX, MSCI Deutschland, Frankreich, Großbritannien, Euro Stoxx 50,
  FTSE Europe) und die **UCITS**-Token von Backed (bCSPX = iShares Core S&P 500 UCITS, Anleihen in Euro und Dollar).
  Auf den Chains der App haben sie gerade keine nennenswerte Liquidität (gehandelt vor allem auf Solana und beim
  Emittenten); ohne den Chip „Handelbar“ sind sie zu sehen.
- **Fonds:** Auswahl nach dem Anbieter des ETFs (iShares, SPDR, Vanguard, Invesco, 21Shares, Global X …), neben dem
  **Emittenten** des Tokens (Ondo, xStocks, Robinhood …). Denselben ETF gibt es oft von mehreren Emittenten.
- **ARKB heißt jetzt TBIT:** 21Shares hat den Bitcoin-ETF zum 15.12.2026 umbenannt („21Shares Bitcoin ETF“); die
  Suche findet beide Ticker.

- **Quellen:** Der Katalog der Fonds, Metalle und Körbe (521 Token und 251 Pools für den Bot, Stand 22.12.2026) stammt aus
  CoinGecko (Kategorien tokenisierte ETFs, ETPs und geschlossene Fonds, Gold, Silber, Rohstoffe, Uran, Index-Token; die
  Fonds der Emittenten Ondo, xStocks, Robinhood, bStocks, Anchored, Reality, Dinari, Backpack, WisdomTree und Superstate;
  seit 1.20.0 auch die ganze Liste der Coins), der Fabrik von Robinhood und dem Vertrag von Coinbase an der Chain und
  Jupiters geprüfter Liste (Solana), mit Adressen je Chain; die Liquidität vom Stand des Katalogs und alle Pools der Token
  von DexScreener. Die Aktien kommen aus denselben Quellen. Live in der App: Fonds und Metalle von **GeckoTerminal**
  (mit dem größten Pool jedes Tokens), Aktien von **DexScreener** (auf X Layer GeckoTerminal), alles auf Solana von
  **Jupiter**, die Zahlen der Pools für den Bot von DexScreener. Die App fragt nacheinander mit Pausen (GeckoTerminal
  erlaubt ohne Schlüssel nur wenige Abfragen in der Minute) und hält die Daten eine Stunde.
- **Auswahl:** Gruppen Aktien, Welt, USA, Europa, Länder, Branchen, Anleihen, Krypto-ETFs, Krypto-Körbe, Edelmetalle,
  Rohstoffe; Chips „Handelbar“ (nur Token mit mindestens 10 Tsd. $ Liquidität auf einer Chain; seit 1.18.0 nicht mehr
  vorgewählt), „Mit Ertrag“,
  Krypto-Körbe, Edelmetalle, S&P 500; Chain, Fonds, Emittent, Suche (auch nach Ticker, Anbieter, Emittent,
  Bestandteil eines Korbs oder Adresse), Sortierung nach Liquidität, APR, Volumen, Marktwert oder Name.
- **Karte:** Kurs, Liquidität, Volumen, Marktwert, Emittent, welchem Fonds er folgt (oder „Korb“), Anbieter, der
  Korb, die Chains mit ihrem größten Pool (Link zu GeckoTerminal), die Liquidität auf Solana (nur Info), die Pools mit
  Ertrag und zugeklappt, was der Token beim Emittenten ist (Deckung, wer kaufen darf, Rücknahme).
- **Kaufen** öffnet den Swap mit dem Token als Ziel und dem größten Guthaben auf seiner Chain zum Bezahlen (der
  beste Weg wird wie immer gewählt, auf der Robinhood Chain auch über USDG oder WETH). Ohne Guthaben auf der Chain
  zeigt die App den Weg über die Bridge. **Pools** öffnet den Pool-Finder mit allen Pools dieses Tokens.
- Gerade liquide sind z. B. PAXG und XAUt (Ethereum), SPY, QQQ, GLD, USO, SLV und SGOV auf der Robinhood Chain, QQQB,
  SPYB, FXIon und CMC20 auf BNB Chain, LCAP auf Base.

**Was du wissen solltest:** Ein tokenisierter ETF ist kein Anteil am ETF, sondern eine Forderung gegen den
Emittenten (Emittentenrisiko). Für Aktien-Token gilt dasselbe: keine Aktie im Depot, kein Stimmrecht. Bei Firmen vor dem
Börsengang gibt es keinen amtlichen Kurs, und die Firmen haben dem Token meist nicht zugestimmt. Am DEX kann der Kurs vom
Vorbild abweichen, vor allem außerhalb der Börsenzeiten und bei wenig Liquidität. Viele Emittenten verkaufen nicht an Personen in den USA oder Großbritannien. Gold-Token wie PAXG und
XAUt stehen für eine Feinunze im Tresor des Emittenten. Nur Token aus der Liste der App zählen, und zwar über ihre
Adresse: Es gibt Fälschungen mit den Namen echter ETFs.

### Vaults („Finden“ → „Vaults“, ab 1.10.0)

Oben im Reiter „Finden“ schaltest du zwischen **Pools** (Liquidität für zwei Token, der Bot verwaltet sie) und
**Vaults** (ein Token, Zinsen) um. Ein Vault nimmt einen Token (z. B. USDC, ETH, cbBTC) und verleiht ihn oder setzt
ihn in Strategien ein; du bekommst Anteile, deren Wert mit dem Ertrag wächst. Kein Rebalance, kein Verlust durch
Preisbewegung zwischen zwei Token, aber das Risiko des Protokolls (Verträge, Kreditausfälle).

- **Quelle:** dieselbe DefiLlama-Liste wie die Pools, nur die Einträge mit einem Token. Gezeigt werden nur
  bekannte Protokolle ohne KYC und ohne Real-World-Assets: Verleihen (Aave, Compound, Fluid, Spark, Venus,
  Moonwell …), Vaults (Morpho, Euler, Yearn, IPOR, Harvest, Beefy, Lagoon …) und Festzins (Pendle PT). Ab 100 Tsd.
  $ TVL, APY zwischen 0,05 und 200 %.
- **Auswahl** (ab 1.14.0 im selben Aussehen wie die Pools): Chips „In der App einzahlbar“ (nur Vaults, bei denen
  die App selbst einzahlen kann), Art (Verleihen, Vault, Festzins) und „Ohne Reward-Token“, Gruppen
  Alle/Stables/ETH/BTC/Andere, Chain und Protokoll mit Logo, Suche, Sortierung „Empfohlen“ (APY, gedeckelt auf den
  30-Tage-Schnitt, mal TVL und Dauer der Daten), APY, Ø 30 Tage, Basis-APY oder TVL, jeweils **hoch → niedrig oder
  niedrig → hoch** (Pfeil-Knopf oder zweites Tippen auf die Sortierung). Mindest-TVL im Filter neben der Suche (ab 1.14.1 Standard „jede TVL“, wählbar ab 1, 10 oder 100 Mio. $).
- **Jeder Vault** als Karte: Token-Logo mit Chain, Name und Art, Protokoll mit Logo, APY groß, Balken Basis/Rewards,
  darunter TVL, Ø 30 Tage, „Tag je 1.000 $“, Token, Art und Dauer der Daten.
- **In der App einzahlen** (Knopf „Einzahlen“): bei Vaults nach dem Standard ERC-4626 von Fluid, Morpho, Euler,
  Yearn, Spark, Sky, IPOR und Harvest auf den Chains der App. Die App liest die Adresse aus DefiLlamas Details,
  prüft, dass der Vault genau den Token der Liste verwaltet und Geld hält, rechnet die Anteile vor (über 2 % weniger
  als ihr Wert: keine Einzahlung), gibt nur den Betrag frei, spielt die Einzahlung vorher durch und sendet erst dann
  (Fingerabdruck/PIN). Bei WETH-Vaults zählt ETH mit und wird vorher umgewandelt. Andere Vaults (Aave, Pendle,
  YO, Superform …) öffnest du mit **„Zum Vault“** auf ihrer Seite.
- **Meine Vaults** (oben in „Vaults“ und als „In Vaults (n)“ auf der Wallet-Karte, zählt im Gesamtguthaben mit):
  Wert jedes Vaults, „Einzahlen“ und **„Abheben“** (alles oder ein Betrag, bei WETH auf Wunsch als ETH). Die App
  spielt das Abheben vorher durch; zahlt der Vault gerade nichts aus (Geld verliehen) oder gilt eine **Sperrfrist**
  nach dem Einzahlen (IPOR Fusion, Harvest Autopilot), sagt sie das und bis wann, und sendet nichts. Vor dem
  Einzahlen in einen solchen Vault warnt die Zusammenfassung („Abheben 1 h gesperrt“).
- **„Verlauf“** (ab 1.11.0): APY und TVL des Vaults über die Zeit, wie bei den Pools.

### Uniswap V3 („Finden“ → „DEXe“, ab 1.4.0)

Der Bot verwaltet jetzt auch **Uniswap-V3-Positionen** auf Base, Ethereum, Arbitrum und OP Mainnet, ab 1.8.0 auch
auf BNB Chain, Polygon und Avalanche, ab 1.10.0 auch auf **Robinhood Chain** (dort der größte DEX, vor allem
Aktien-Token gegen USDG) und **Unichain**: Rebalance, Compound, Rest nachlegen, wie bei Aero.

- **Anlegen:** Unter „Finden“ → „DEXe“ auf „Öffnen“ bei Uniswap tippen. app.uniswap.org öffnet sich im Browser der App,
  angemeldet mit der Wallet der App. Eine neue V3-Position erscheint danach von selbst in der App.
- **Hinzufügen:** Positionsnummer und Chain eintragen, oder „Uniswap-Positionen der Wallet auf allen Chains suchen“.
- **Unterschiede zu Aero:** Uniswap hat kein Gauge, also kein Staken und keine AERO-Rewards; die Position verdient
  Handelsgebühren. Pools haben eine **Gebührenstufe** (0,01 %, 0,05 %, 0,3 %, 1 %) statt Tick-Spacing; die Karte
  zeigt sie an. Die Gebühren-APR misst die App selbst aus dem Pool (feeGrowthGlobal). Ab 1.33.0 liest sie dafür beim
  ersten Mal auch den Stand von vor einer Stunde (sonst 20 bzw. 11 Minuten), dann steht die APR schon bei der nächsten
  Prüfung da; kennt der RPC keine älteren Blöcke (Polygon, Robinhood Chain), kommt der erste Wert nach etwa
  10 Minuten, solange die App läuft.
- **Verträge:** NonfungiblePositionManager, SwapRouter02 und QuoterV2 von Uniswap (Adressen in `src/dexes.ts`).
  Getauscht wird nur im Pool der Position bzw. in einem Uniswap-Pool derselben Token.

### Uniswap V4 („Finden“ → „DEXe“, ab 1.9.0)

Der Bot verwaltet auch **Uniswap-V4-Positionen** auf Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon,
Avalanche und Unichain, ab 1.10.0 auch auf Robinhood Chain: Rebalance, Compound, Rest nachlegen, wie bei Uniswap V3. Oben unter „Finden“ → „DEXe“ Uniswap V4
wählen.

- **Pools mit Hook (ab 1.11.0, neue Regel ab 1.66.3):** Ein Hook ist ein Zusatzvertrag, den der Pool bei Tauschen, Ein- und
  Auszahlungen aufruft. Welche Rechte er hat, steht in den letzten Stellen seiner Adresse und lässt sich nie mehr ändern.
  - **Neue Positionen** legt die App an, wenn der Hook bei Ein- und Auszahlungen gar nicht gefragt wird. Dann kommst du immer an dein
    Geld, egal was der Hook tut.
  - **Einen Teil der Tausche** darf er behalten. Wie viel, misst die App an der Chain mit simulierten Tauschen in beide Richtungen
    und zeigt es vor dem Anlegen groß an. Kostet ein Tausch mehr als 3 %, legt sie dort nicht an, und ein laufender Bot
    tauscht nicht in diesem Pool: Er nimmt einen anderen Weg (KyberSwap), oder er wartet und meldet dir, warum.
  - **Der Betreiber kann seinen Teil ändern.** Deshalb misst der Bot vor jedem Tausch neu, und der Mindestbetrag jedes Tauschs gilt weiter.
  - **Vorhandene Positionen** in Pools, deren Hook Ein- und Auszahlungen ablehnen, aber keine Beträge verändern darf, verwaltet der
    Bot wie bisher. Darf der Hook dabei Beträge verändern, lehnt der Bot die Position ab und nennt die Rechte.
- **Natives ETH:** Viele V4-Pools enthalten ETH direkt statt WETH. Der Bot bucht es als **WETH**: Beim Auszahlen
  wird das ETH in derselben Transaktion in WETH umgewandelt, beim Einzahlen aus WETH. Dein ETH für Gas bleibt
  unberührt, der Rest liegt als WETH im Wallet und zählt beim nächsten Rebalance mit. Pools ETH/WETH nimmt er nicht
  (am 19.12.2026 führt DefiLlama genau einen: Ethereum, 64 Tsd. $ TVL, 0,15 % APY; der Kurs ist fest 1:1).
- **Freigaben über Permit2:** V4 nimmt Token über den Permit2-Vertrag von Uniswap. Der Bot gibt dem Permit2-Vertrag
  nur den Betrag des jeweiligen Schritts frei (eine Transaktion). **Neu in 1.42.0:** Die Freigabe von Permit2 an den
  Position-Manager bzw. den Universal Router ist keine eigene Transaktion mehr, sondern eine Signatur, die in der
  Transaktion des Schritts mitgeht (gilt eine Stunde und nur für den Betrag). Das spart bei einem Rebalance bis zu
  drei Transaktionen. Hat deine Wallet Code (eine EIP-7702-Delegation, z. B. ein „Smart Account“ von MetaMask mit
  demselben Schlüssel), prüft Permit2 die Signatur über diesen Code; dann nimmt der Bot wie bisher eine
  Freigabe-Transaktion (gilt eine Woche, nur der Betrag). Beim Anlegen in einem Pool mit ETH gibt er den Rest, der
  dabei voraussichtlich übrig bleibt, gleich mit frei (etwas mehr als den Betrag), damit das Nachlegen danach ohne
  neue Freigaben auskommt.
- **Anlegen:** aus dem Pool-Finder („Im Bot anlegen“, auch mit ETH) oder auf app.uniswap.org im Browser der App; die
  neue Position erscheint von selbst in der App.
- **Finden (ab 1.60.0 alle, auch alte):** „Uniswap V4-Positionen der Wallet auf allen Chains suchen“ findet jede
  Position, egal wie alt. Uniswap V4 führt keine Liste je Wallet; die App liest deshalb den Besitzer jeder Nummer, die
  neueste zuerst, bis so viele gefunden sind, wie der Vertrag für die Wallet zählt (nur lesen, 20.000 Nummern je
  Abfrage; beim Test Ethereum 13 s, BNB Chain 14 s, Base 19 s). Reicht die Zeit nicht (auf der Robinhood Chain gibt es
  über 4 Millionen Nummern), sagt die App das, und die nächste Suche macht dort weiter. Bis 1.59.0 sah sie nur die
  letzten Tage. Hinzufügen geht weiter auch mit Nummer und Chain (die Nummer steht auf app.uniswap.org).
- **Pool mit Hook im Browser angelegt:** Darf der Hook beim Ein- und Auszahlen keine Beträge verändern, übernimmt die App die Position
  wie jede andere; sonst nicht, und sie sagt gleich, warum.
- **Verträge:** PositionManager, StateView, V4Quoter, UniversalRouter und Permit2 von Uniswap (Adressen in
  `src/dexes.ts`, auf allen acht Chains geprüft: derselbe PoolManager, WETH der Chain). Getauscht wird im Pool der
  Position. Beim Tauschen in der Wallet fragt die App die V4-Pools des Paares direkt (wie die anderen DEXe) und
  vergleicht mit KyberSwap.

### PancakeSwap V3 („Finden“ → „DEXe“, ab 1.7.0)

Wie Uniswap V3, auf **Base, Ethereum, Arbitrum** und (ab 1.8.0) **BNB Chain**. Oben unter „Finden“ → „DEXe“
PancakeSwap V3 wählen: anlegen auf pancake.xyz (früher pancakeswap.finance, das jetzt dorthin umleitet) im Browser
der App, hinzufügen per Nummer oder suchen.

- **Gebührenstufen** 0,01 %, 0,05 %, 0,25 % und 1 %. Der Bot verdient mit PancakeSwap-Positionen die
  Handelsgebühren, auf BNB Chain ab 1.31.0 zusätzlich **CAKE** in der Farm (siehe unten). Bis 1.30.1 machte er kein
  CAKE-Farming.
- **Verträge:** NonfungiblePositionManager, SwapRouter (V3) und QuoterV2 von PancakeSwap (Adressen in
  `src/dexes.ts`, auf den Chains geprüft: dieselbe Factory, derselbe Deployer, WETH bzw. WBNB der Chain).

#### CAKE-Farm (MasterChef V3, ab 1.31.0)

Auf der **BNB Chain** zahlt PancakeSwap für Positionen in seinen Farmen **CAKE**, zusätzlich zu den
Handelsgebühren. Die Farm ist der **MasterChef V3** (`0x556B…d59e`); auf Base, Ethereum und Arbitrum haben die
MasterChefs keine laufenden Farmen mehr (Stand 18.12.2026). Am 18.12.2026 liefen auf der BNB Chain 54 Farmen mit
zusammen gut 3.100 CAKE am Tag.

- **In die Farm:** Der Schalter „In die Farm“ an der Positionskarte (oder „In die Farm (CAKE-Rewards)“ beim Anlegen)
  schickt das NFT an den MasterChef. Die Position bleibt deine; nur du kannst sie dort wieder abholen. Anders als bei
  Aero verdient eine gefarmte Position **weiter ihre Gebühren**, die CAKE kommen dazu. Es gibt keine
  Mindest-Stakezeit.
- **Rebalance:** Der Bot holt die Position aus der Farm (dabei kommen die offenen CAKE mit), zieht die Liquidität ab,
  tauscht die CAKE in die Token des Pools, legt die neue Position an und bringt sie wieder in die Farm.
- **Compound, Erhöhen, Verringern, Abholen** gehen, ohne die Farm zu verlassen: Der MasterChef reicht diese
  Aufrufe an den Position-Manager weiter, die CAKE holt der Bot im selben Aufruf ab (harvest).
- **APR:** Die Karte zeigt die CAKE-APR der Position aus den Raten der Farm (CAKE je Sekunde für den Pool, geteilt
  durch die gefarmte Liquidität im Bereich der Position), ohne veCAKE-Boost. Mit Boost gibt es bis zu doppelt so viel
  CAKE; den Boost stellt man auf pancake.xyz ein, die App ändert ihn nicht. Ab 1.33.0 ist die große Zahl „APR live“
  einer gefarmten Position **CAKE und Gebühren zusammen** (vorher nur CAKE), wie im Schalter darunter, und die
  Gebühren-APR steht schon ab der zweiten Prüfung da (die App liest den Stand des Pools von vor einer Stunde).
- **Pool-Finder:** Die CAKE-Farmen der BNB Chain liest er direkt aus dem MasterChef (Quelle „Chain“), mit „APR je
  Range“ wie bei Aero: In der Farm zählen CAKE und Gebühren zusammen. Die Gebühren kommen ab 1.33.0 aus dem Volumen
  der letzten 24 Stunden bei DexScreener, ohne den Anteil des Protokolls (siehe Pool-Finder).
- **Seite „DEXe“** (ab 1.33.0): Unter der Karte von PancakeSwap steht „CAKE-Farmen“ mit der Zahl der Farmen, den CAKE
  eines Tages in Dollar und den drei Farmen mit der besten APR einer neuen Position (1.000 $, ±1,5 %, CAKE und
  Gebühren, ab 100 Tsd. $ TVL), jede mit „Anlegen“. Dieselbe Karte gibt es für Aero und up. („Pools mit Gauge“).
- **Geprüft** auf einem Fork der BNB Chain mit dem echten MasterChef (`npm run e2e:pancake-farm-fork`): Rebalance
  mit CAKE beim Verlassen der Farm, Tausch, neue Position wieder in der Farm, Compound in der Farm. Nicht mit echtem
  Geld.

### SushiSwap V3 („Finden“ → „DEXe“, ab 1.8.0)

Wie Uniswap V3 (SushiSwap V3 ist eine Kopie davon), auf **Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain und
Polygon**. Oben unter „Finden“ → „DEXe“ SushiSwap V3 wählen: anlegen auf www.sushi.com im Browser der App, hinzufügen per
Nummer, suchen oder direkt aus dem Pool-Finder. Gebührenstufen wie Uniswap (0,01 %, 0,05 %, 0,3 %, 1 %); getauscht
wird über den ersten V3-SwapRouter (wie bei PancakeSwap). Kein Gauge, die Position verdient Handelsgebühren.

### QuickSwap V3 und Camelot V3 („Finden“ → „DEXe“, ab 1.11.0)

Zwei DEXe auf **Algebra**, einer anderen Weiterentwicklung von Uniswap V3: **QuickSwap V3** auf **Polygon** (der
größte DEX dort nach Uniswap) und **Camelot V3** auf **Arbitrum**. Rebalance, Compound, Nachlegen, Tauschen und
„Position anlegen“ wie bei Uniswap V3. Die Unterschiede, um die sich die App kümmert:

- **Ein Pool je Paar**, ohne Gebührenstufen. Die Gebühr ändert sich mit der Schwankung des Preises
  (**dynamische Gebühr**); an der Position steht die Gebühr, die der Pool gerade nimmt.
- Der Abstand der Ticks steht im Pool (QuickSwap meist 60, Camelot je Pool, z. B. 10); die Range wird daran
  ausgerichtet.
- Der Quoter nennt keinen Preis nach dem Tausch. Die App fragt deshalb zweimal (die Menge und 0,1 % mehr) und
  liest daraus den Preis am Ende des Tauschs, wie bei Uniswap V4. Das braucht der Schutz vor zu dünnen Pools.
- Farming-Belohnungen (Incentives) von QuickSwap und Camelot holt der Bot nicht ab, die Position verdient die
  Handelsgebühren. An der Chain nachgesehen am 22.12.2026: Es gibt dort zurzeit nichts zu holen. Camelot V3 hat kein
  Farming, und von 178 geprüften QuickSwap-Pools haben zwar 30 noch eine Farm, aber keine zahlt mehr aus. Kampagnen
  über Merkl zeigt die App (ab 1.59.0) wie bei den anderen DEXen.

Oben unter „Finden“ → „DEXe“ QuickSwap V3 oder Camelot V3 wählen: anlegen auf quickswap.exchange bzw. app.camelot.exchange
im Browser der App (mit der Wallet), hinzufügen per Nummer, suchen oder (Camelot) direkt aus dem Pool-Finder.
Geprüft auf Kopien von Polygon und Arbitrum mit den echten Verträgen und Pools: Anlegen mit 300 USDC (Rest unter
0,05 USDC) und ein Rebalance durch den Bot in einem Zug (ein Tausch, neue Range um den Preis, Rest 0,07 % bzw.
0,01 %).

### Pharaoh V3 („Finden“ → „DEXe“, ab 1.12.0)

**Pharaoh** ist der größte DEX für konzentrierte Liquidität auf **Avalanche**, eine Weiterentwicklung von Ramses V3
(Uniswap V3). Rebalance, Compound, Nachlegen, Tauschen und „Position anlegen“ wie bei Aero. Die Unterschiede:

- Pools nach **Tick-Spacing** wie bei Aero (z. B. CL10), die **Gebühr ändert sich**; an der Position steht die
  Gebühr, die der Pool gerade nimmt.
- Fast der ganze Ertrag sind **PHAR-Rewards**: Das Gauge des Pools zahlt sie **direkt an die Position**, ohne
  Staken (die Gebühren gehen größtenteils an die Voter). Die Positionskarte zeigt „Offene Gebühren und
  PHAR-Rewards“. Der Bot holt die PHAR bei jedem Rebalance (in derselben Transaktion wie das Abziehen) und bei jedem
  Compound ab, tauscht sie über den besten Pharaoh-Pool in einen der beiden Token und zahlt sie wieder ein.
- Der APR an der Position zählt ab 1.54.0 die PHAR mit (vorher nur die Gebühren): die Rate des Gauges dieser Woche
  (`rewardRate` von der Chain), geteilt durch die Liquidität am Preis, wie die Gebühren. Das gilt auch für Ramses V3
  auf HyperEVM (RAM). Auf einer Kopie von Avalanche zeigte eine neue Position WAVAX/USDC mit ±1,5 % 197 % PHAR-APR.
- Andere Rewards des Gauges (z. B. xPHAR oder Anreize in anderen Token) holt der Bot nicht ab; die gibt es auf
  phar.gg. Die alten, leeren Positionen bleiben im Wallet, ihre Rewards gehen also nicht verloren.

Oben unter „Finden“ → „DEXe“ Pharaoh V3 wählen: anlegen auf www.phar.gg im Browser der App (mit der Wallet), hinzufügen per
Nummer, suchen oder direkt aus dem Pool-Finder. Rechner-Bot: `DEX=pharaoh-v3`.
Geprüft auf einer Kopie von Avalanche mit den echten Verträgen und dem echten WAVAX/USDC-Pool: eine Position
verdient eine Stunde PHAR, ein großer Verkauf schiebt den Preis aus der Range, der Bot rebalanced in einem Zug, holt
die PHAR ab, tauscht und zahlt sie mit ein.

### Blackhole CLMM und Thena Integral („Finden“ → „DEXe“, ab 1.13.0)

Zwei DEXe auf **Algebra Integral** mit **Farming**: **Blackhole CLMM** auf **Avalanche** (Rewards in BLACK) und
**Thena Integral** auf **BNB Chain** (Rewards in THE). Rebalance, Compound, Nachlegen, Tauschen und „Position
anlegen“ wie bei Aero. Die Unterschiede:

- **Staken heißt hier Farmen:** Die Position kommt in die Farm des Pools und **bleibt dabei in deinem Wallet**. Die
  Farm zahlt BLACK bzw. THE. Die Handelsgebühren der Farm-Pools gehen ganz an die Voter; eine Position außerhalb der
  Farm verdient dort deshalb nichts. Die App zeigt das an der Position (Gebühren 0 %).
- **Rebalance:** Der Bot holt die Position aus der Farm und die Rewards in **einer** Transaktion, zieht ab, tauscht
  die Rewards in einen der beiden Token, legt die neue Position an und bringt sie wieder in die Farm.
  **Compound:** Er holt nur die Rewards ab, die Position bleibt in der Farm. Eine Mindest-Stakezeit gibt es nicht.
- Der Schalter „Erträge“ heißt hier **„In die Farm“ / „Aus der Farm“**. Der APR an der Position kommt aus der Farm
  selbst (was sie gerade je Sekunde zahlt, geteilt durch die Liquidität in der Farm am aktuellen Preis).
- Blackhole hat Pools nach **Tick-Spacing** (CL1, CL50, CL200), Thena **einen Pool je Paar**; die Gebühr ändert
  sich bei beiden. Eine Range muss mindestens so breit sein, wie die Farm verlangt (bei Blackhole CL200 eine
  Tick-Spacing-Stufe), sonst bleibt die Position mit Hinweis außerhalb der Farm.
- Die Rewards tauscht der Bot über einen direkten Pool in einen der beiden Token. Gibt es keinen, bleiben sie im
  Wallet.
- **Gebühren-Pools von Thena (ab 1.60.0):** Für manche Paare gibt es neben dem Farm-Pool einen zweiten **ohne Farm** (z. B.
  BTCB/WBNB). Dort bekommt die Liquidität die Handelsgebühren (Thena behält 12 %), THE gibt es keine. Der Bot
  verwaltet beide; an der Karte und in der Position steht „ohne Farm“, einen Schalter „In die Farm“ gibt es dort nicht.

Oben unter „Finden“ → „DEXe“ Blackhole CLMM oder Thena Integral wählen: anlegen auf blackhole.xyz bzw. thena.fi im Browser
der App (mit der Wallet), hinzufügen per Nummer, suchen oder direkt aus dem Pool-Finder. Rechner-Bot:
`DEX=blackhole-clmm` bzw. `DEX=thena-integral`.
Geprüft auf Kopien von Avalanche und BNB Chain mit den echten Verträgen, Pools und Farmen: Eine Position in der Farm
verdient eine Stunde, ein großer Verkauf schiebt den Preis aus der Range, der Bot rebalanced in einem Zug und bringt
die neue Position wieder in die Farm. „Position anlegen“ mit 300 USDC kommt in die Farm.

### up. auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.18.0)

**up.** (up33.io) ist ein DEX auf der **Robinhood Chain**, eine Kopie des ersten Aerodrome Slipstream (Pools nach
Tick-Spacing, Gauges zum Staken, Rewards in **UP**). Er funktioniert wie Aero: Rebalance, Compound, Nachlegen,
Staken, Tauschen und „Position anlegen“. Die Unterschiede:

- Die Gauges sind die **klassischen** von Aerodrome: Sie zahlen UP mit einer festen Rate je Woche (`rewardRate`), ohne
  Mindest-Stakezeit. Die Reward-APR misst die App aus dieser Rate und der gestakten Liquidität am Preis.
- Wer nicht staked, bekommt die Handelsgebühren abzüglich 10 % (die gehen an die Voter); der Anteil der gestakten
  Liquidität geht ganz an die Voter, wie bei Aero.
- Die Pools von up. stehen im Pool-Finder (Quelle „Chain“, DefiLlama führt up. nicht), mit APR je Range.

Oben unter „Finden“ → „DEXe“ up. wählen: anlegen auf www.up33.io im Browser der App (mit der Wallet), hinzufügen per Nummer,
suchen oder direkt aus dem Pool-Finder. Rechner-Bot: `DEX=up`. Die Verträge sind an der Chain geprüft
(Position-Manager, SwapRouter und QuoterV2 melden dieselbe Factory); an einer echten Position ist up. noch nicht
geprüft.

### Ramses V3 auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.21.0)

**Ramses V3** (ramses.xyz) ist ein DEX auf der **Robinhood Chain** mit demselben Code wie Pharaoh V3 (Pools nach
Tick-Spacing, dynamische Gebühr). Dort liegen Pools mit den ETF-Token von Robinhood: SPY/USDG (223 Tsd. $ am
17.12.2026), GLD/USDG, QQQ/USDG, SGOV/USDG, WETH/SPY. Der Bot kann Rebalance, Compound, Nachlegen, Erhöhen,
Verringern, Abholen, Tauschen und „Position anlegen“. Die Unterschiede:

- **Keine Rewards:** Auf der Robinhood Chain hat Ramses keinen Voter und keine Gauges. Positionen verdienen nur die
  Handelsgebühren; zu staken gibt es nichts.
- **Eigener Quoter:** Ramses hat auf der Robinhood Chain keinen Quoter-Vertrag. Die App rechnet Tausche deshalb mit
  einem eigenen kleinen Quoter (`scripts/quoter/SwapQuoter.sol`), den sie **nur in der Simulation** (`eth_call` mit
  State-Override) an eine freie Adresse legt: Er tauscht im echten Pool und bricht den Tausch gleich wieder ab; zurück
  kommen der Betrag und der Preis danach. Auf der Chain wird dabei nichts angelegt, gesendet wird nur der normale
  Tausch über den SwapRouter von Ramses.
- Die Pools mit ETF-Token stehen im Pool-Finder (mit den Zahlen von DexScreener, wie die übrigen Pools des
  ETF-Katalogs).

Oben unter „Finden“ → „DEXe“ Ramses V3 wählen: anlegen auf www.ramses.xyz im Browser der App (mit der Wallet), hinzufügen
per Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=ramses-v3`. Geprüft auf einer Kopie
der Robinhood Chain mit den echten Verträgen (Position SPY/USDG CL1 mit 300 USDG angelegt, Rest fast 0) und im lokalen
Test (der eigene Quoter rechnet genau wie der QuoterV2 von Uniswap); an einer echten Position noch nicht.

### Fables auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.34.0)

**Fables** (www.fables.fi) ist ein DEX auf der **Robinhood Chain** aus Uniswap-V4-Pools mit eigenem **Hook**. Die
Gebühr setzt der Hook bei jedem Tausch (bei Aktien nach Handelszeiten, bei Krypto nach der Schwankung). Am 18.12.2026
hatte Fables 24 Märkte mit zusammen gut 2,6 Mio. $ (DefiLlama), die meisten gegen USDG. Der Bot kann Rebalance,
Compound, Nachlegen, Erhöhen, Verringern, Abholen, Staken und Entstaken, „Position anlegen“ (auch aus dem
Pool-Finder) und Tauschen. Die Unterschiede:

- **Keine NFTs:** Eine Position ist ein Bestand an **Anteilen einer Range** im Hook (ERC-6909), keine Nummer eines
  NFTs. Die App nennt sie mit der Nummer der Range (`keccak256(poolId, tickLower, tickUpper)`, 78 Ziffern) und zeigt
  sie gekürzt als „72dc50…84f2“. Hinzufügen per Nummer geht mit der Zahl oder mit `0x…`.
- **Staken:** Gestakte Anteile verdienen **FABLES** statt der Gebühren (die gehen an die Voter). Staken geht nur in
  Märkten, die durch Stimmen gerade FABLES verdienen. Es gibt keine Mindest-Stakezeit; Abziehen geht jederzeit und
  entstakt die Anteile dabei selbst.
- **FABLES:** Fables rechnet stündlich ab, verteilt nach dem Wert der gestakten Liquidität in der Range (jede Breite
  bekommt dieselbe APR, solange der Preis drin ist) und höchstens so viel, wie die Gebühren der eigenen gestakten
  Liquidität an **Fee Credits** bringen (der Faktor ist nicht veröffentlicht). Abgeholt wird über einen Beweis
  (Merkle-Proof) aus einer Datei von fables.fi, die für alle Wallets dieselbe ist (`fables-proofs.s3.amazonaws.com`).
  Der Bot holt die FABLES bei jedem Rebalance und Compound ab (eine Abholung gilt für **alle** Fables-Positionen der
  Wallet), tauscht sie in die Token des Pools und zahlt sie mit ein. Vor dem Abholen prüft die App den Beweis gegen
  einen der letzten Roots des Stream-Vertrags; nicht abgeholte FABLES verfallen nicht.
- **Gebühren** einer ungestakten Position bucht der Hook beim Abziehen; der Bot holt sie danach mit `claimFees` ab
  (abzüglich der Claim-Fee von Fables).
- **Pools mit ETH** (z. B. ETH/USDG, der größte Fables-Pool; neu in 1.41.0): Ihr Hook will natives ETH, der Bot
  rechnet wie bei Uniswap V4 mit WETH. Vor dem Einzahlen wandelt er genau den nötigen Betrag WETH in ETH um (der Hook
  erstattet, was die Liquidität nicht braucht), und alles, was als ETH zurückkommt (Abziehen, Gebühren, die
  Erstattung), wandelt er gleich wieder in WETH um. Den Betrag liest er aus dem Guthaben der Wallet vor und nach der
  Transaktion plus deren Gebühr; dein ETH für Gas fasst er nicht an. Das kostet zwei bis drei kleine Transaktionen mehr
  je Rebalance (auf der Robinhood Chain Bruchteile eines Cents). „Position anlegen“ geht dort auch mit ETH.
- **Pool-Finder:** Die Fables-Pools kommen von DefiLlama (Projekt „fables“) mit „APR je Range“: gestakt überall
  dieselbe Zahl (DefiLlamas Durchschnitt der Epoch für gestakte Liquidität in der Range). Die echte APR kann darunter
  liegen, auch 0 (Fee Credits). Die Gebühren ungestakter Positionen misst die App dort nicht.
- **Positionen finden (ab 1.46.0 auch in der Web-App):** Jede Einzahlung prägt Anteile der Range an die Wallet; die
  Suche liest diese Ereignisse aus den Logs der Robinhood Chain (je Hook in Abschnitten von 10 Mio. Blöcken: beim ersten
  Mal etwa 130 Anfragen, gut eine Minute; danach merkt sich die App, wie weit sie gesucht hat, und braucht 13
  Anfragen, wenige Sekunden). Drosselt das RPC die Suche, macht die nächste dort weiter, wo sie stand; der Bot auf der
  Chain merkt davon nichts (die Suche hat eine eigene Verbindung). Die Android-App fragt zusätzlich den Indexer von fables.fi (die einzige Anfrage mit der
  Adresse der Wallet). Gesucht wird nur, wenn die Wallet auf der Robinhood Chain schon Transaktionen hat; jede Range
  wird an der Chain geprüft. Live verglichen (19.12.2026): dieselben Ranges wie der Indexer.
- **Web-App (iPhone/iPad, ab 1.35.0):** fables.fi und die Beweis-Datei auf S3 erlauben keine Anfragen aus anderen
  Seiten (kein CORS). Ein GitHub-Job kopiert die Beweis-Datei alle 15 min auf den Branch `fables-daten`, aufgeteilt
  nach dem ersten Byte der Adresse; die Web-App liest dort nur ihren Teil (wenige KB) und prüft jeden Beweis gegen die
  Roots des Stream-Vertrags. So zeigt und holt sie die FABLES wie die Android-App. Die Android-App nimmt die Kopie,
  wenn S3 nicht antwortet. Fables-Positionen findet die Web-App seit 1.46.0 über die Logs der Chain (siehe oben).
  Ab 1.60.0 liegt dort auch die gemessene APR gestakter Positionen der letzten Woche: „APR live“ zeigt sie jetzt auch in
  der Web-App.
- **Immer lesbar (ab 1.35.0):** Der Bot merkt sich den zuletzt geprüften Beweis der Wallet. Kommt keine Datei der
  neuesten Abrechnung (kein Netz, Kopie verspätet), zeigt die Karte die FABLES einer früheren Abrechnung, die der
  Stream in der letzten Woche gebucht hat, als „mindestens …“ mit ihrer Uhrzeit (abgeholt wird nur mit einem der drei
  neuesten Roots). Die Karte nennt die FABLES der ganzen Wallet; in den Summen der Übersicht zählen sie einmal.
  „APR live“ einer gestakten Position kommt aus dem Pool-Finder (DefiLlama: FABLES über die gestakte Liquidität in der
  Range, ein Pool je Paar).

Oben unter „Finden“ → „DEXe“ Fables wählen: anlegen auf www.fables.fi im Browser der App (mit der Wallet), hinzufügen per
Nummer der Range, suchen (Android) oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=fables` mit
`POSITION_ID` = Nummer der Range. Geprüft auf einer Kopie der Robinhood Chain mit den echten Hooks, Pools, der
Registry und dem Stream (`npm run e2e:fables-fork`, siehe „Für Entwickler“); an einer echten Position und mit echtem
Geld noch nicht.

### Nest auf HyperEVM („Finden“ → „DEXe“, ab 1.36.0)

**Nest** (app.usenest.xyz) ist ein ve(3,3)-DEX auf **HyperEVM** aus Pools von **Algebra Integral**: ein Pool je Paar,
die Gebühr setzt ein Plugin bei jedem Tausch neu. Am 19.12.2026 hatte Nest bei DefiLlama 36 Pools (Projekt „nest-cl“),
z. B. WHYPE/USDC mit gut 40 % APR in NEST. Der Bot kann Rebalance, Compound, Nachlegen, Erhöhen, Verringern, Abholen,
„Position anlegen“ (auch aus dem Pool-Finder) und Tauschen. Die Unterschiede:

- **Kein Staken:** Die Position (ein NFT) bleibt in deinem Wallet und verdient **NEST**, solange der Preis in ihrer
  Range liegt. In den Pools mit NEST gehen die **Handelsgebühren ganz an die Voter** (Anteil der Community 100 %):
  Gebühren sammelt der Bot dort keine ein. Die Karte nennt beim Anlegen, ob der Pool seine Gebühren abgibt.
- **NEST zählt der Server von Nest**, nicht ein Vertrag an der Chain, und zwar für die **ganze Wallet** (alle
  Nest-Positionen zusammen). Die App fragt den Server (`app.usenest.xyz`, nur mit der Adresse der Wallet) nach dem
  Stand und einer Unterschrift und holt die NEST damit am Vertrag von Nest ab (`GaugeRewarder`, die Unterschrift gilt
  eine Stunde). Der Bot holt sie bei jedem Rebalance und Compound ab, tauscht sie in die Token des Pools und zahlt sie
  mit ein. Eine Abholung gilt für alle Nest-Positionen der Wallet: Hast du mehrere, landet beim Compound alles in der
  einen Position. „Abholen“ an der Karte holt die NEST ins Wallet (getauscht, wenn du „Auszahlen als“ wählst).
- **Meldungen an Nest:** Wie die Seite von Nest meldet die App nach dem Anlegen, Erhöhen, Verringern und Abholen den
  Hash der Transaktion an den Server von Nest (sonst zählt er die neue Range eventuell später). Antwortet der Server
  nicht, läuft der Bot weiter; die NEST bleiben dann auf app.usenest.xyz abholbar.
- **Karte:** „x NEST (ganze Wallet) · Stand hh:mm“ (der Stand des Servers). „APR live“ kommt aus dem Pool-Finder
  (DefiLlama, Durchschnitt des Pools), solange der Preis in der Range ist. In den Summen der Übersicht zählen die NEST
  der Wallet einmal.
- **Pool-Finder:** Die Pools kommen von DefiLlama mit „APR je Range“ (die NEST des Pools geteilt durch die Liquidität
  am Preis, je enger die Range, desto mehr, solange der Preis drin bleibt).

Oben unter „Finden“ → „DEXe“ Nest wählen: anlegen auf app.usenest.xyz im Browser der App (mit der Wallet), hinzufügen per
Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=nest-cl`. Geprüft auf einer Kopie von
HyperEVM mit den echten Verträgen und Pools von Nest (`npm run e2e:nest-fork`, „Position anlegen“ mit
`FORK_CHAIN=999 FORK_DEXES=nest-cl npm run fork:anlegen`); die Abholung dort mit einer eigenen Unterschrift (der
Schlüssel von Nest ist auf der Kopie ersetzt). Mit dem echten Server nur gelesen; an einer echten Position und mit
echtem Geld noch nicht.

### KittenSwap auf HyperEVM („Finden“ → „DEXe“, ab 1.37.0)

**KittenSwap** (app.kittenswap.finance) ist ein ve(3,3)-DEX auf **HyperEVM** auf **Algebra Integral**, gebaut wie
Thena: ein Pool je Paar, die Gebühr setzt ein Plugin bei jedem Tausch neu, die **Farm** des Pools zahlt **KITTEN**. Am
19.12.2026 hatte KittenSwap bei DefiLlama 4 Farmen mit KITTEN (Projekt „kittenswap-algebra“, „Dynamic Fees, gauged“),
z. B. WHYPE/USDC mit gut 200 % APR in KITTEN. Der Bot kann Rebalance, Compound, Nachlegen, Erhöhen, Verringern,
Abholen, „Position anlegen“ (auch aus dem Pool-Finder) und Tauschen, alles wie bei Blackhole und Thena:

- **Staken heißt Farmen:** Die Position kommt in die Farm des Pools und bleibt dabei in deinem Wallet. In den Farm-Pools
  gehen die Handelsgebühren ganz an die Voter; außerhalb der Farm verdient eine Position dort nichts.
- **Rebalance:** aus der Farm holen und die KITTEN abholen (eine Transaktion), abziehen, KITTEN über den Pool
  WHYPE/KITTEN tauschen, neu anlegen, wieder in die Farm. **Compound:** nur die KITTEN abholen, die Position bleibt in
  der Farm. Eine Mindest-Stakezeit gibt es nicht.
- **Gebühren-Pools (ab 1.60.0):** KittenSwap hat für manche Paare zusätzlich einen Pool **ohne Farm** (z. B. WHYPE/USDC,
  gut 1 Mio. $). Dort gehen die Handelsgebühren an die Liquidität (KittenSwap behält 7,5 %), KITTEN gibt es keine. Der Bot
  verwaltet beide Arten; der Pool-Finder nennt sie „Gebühren-Pool“.
- **Kein Quoter an der Chain:** Die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor (ihr eigener
  kleiner Quoter, nur in der Simulation; er versteht seit 1.37.0 auch Pools von Algebra). Gas bezahlst du in HYPE.

Oben unter „Finden“ → „DEXe“ KittenSwap wählen: anlegen auf app.kittenswap.finance im Browser der App (mit der Wallet),
hinzufügen per Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=kittenswap`. Geprüft auf
einer Kopie von HyperEVM mit den echten Verträgen, Pools und Farmen von KittenSwap (`FORK_CHAIN=999 npm run
e2e:integral-fork`, „Position anlegen“ mit `FORK_CHAIN=999 FORK_DEXES=kittenswap npm run fork:anlegen`); an einer
echten Position und mit echtem Geld noch nicht.

### Hybra auf HyperEVM („Finden“ → „DEXe“, ab 1.38.0)

**Hybra** (hybra.finance) ist ein ve(3,3)-DEX auf **HyperEVM**, ein Ableger von Blackhole mit Pools wie das erste
Aerodrome Slipstream (wie up.): Pools nach Tick-Spacing (CL1 bis CL2000), die Gebühr setzt ein Modul je Tausch neu, ein
**Gauge** je Pool zahlt **HYBR** an gestakte Positionen. Am 19.12.2026 hatte Hybra 67 Pools mit Gauge (DefiLlama:
Projekt „hybra-v4“, 13 Pools ab 10 Tsd. $, z. B. WHYPE/USDC mit knapp 50 % APR in HYBR). Der Bot kann Rebalance,
Compound, Nachlegen, Erhöhen, Verringern, Abholen, „Position anlegen“ (auch aus dem Pool-Finder) und Tauschen:

- **Staken wie bei Aero:** Die gestakte Position liegt im Gauge. Die Handelsgebühren gehen bei Hybra ganz an die Voter;
  anders als bei Aero verdient eine Position auch ungestakt keine Gebühren (unstakedFee 100 %). Eine Mindest-Stakezeit
  gibt es nicht.
- **rHYBR statt HYBR:** Das Gauge zahlt seine Rewards als rHYBR, die man beim Abholen einlöst: in HYBR zu gerade 80 %
  (der Rest geht an die gHYBR-Halter), 1:1 nur als veHYBR mit der längsten Sperre oder als gHYBR (24 Stunden gesperrt,
  danach nur über den kleinen Pool HYBR/gHYBR oder als gesperrtes veHYBR heraus). Der Bot nimmt **HYBR** und tauscht sie
  wie AERO; die Karte und die APR zeigen, was nach dem Einlösen ankommt (der Satz wird an rHYBR gelesen), der Pool-Finder
  rechnet DefiLlamas APR ebenso mit 80 %.
- **Rebalance:** Position aus dem Gauge holen (die HYBR kommen in derselben Transaktion), abziehen, HYBR über den Pool
  HYBR/WHYPE tauschen, neu anlegen und wieder staken. **Compound:** wie bei Aero entstaken, einzahlen, wieder staken.
  **Abholen** ohne Entstaken geht über den GaugeManager von Hybra.
- **Suche:** Hybras Gauges verraten ihre Staker nicht (kein `stakedValues`); `earned()` antwortet nur dem, der gestakt
  hat. Die App fragt deshalb in einem simulierten Aufruf als deine Wallet (nur Lesen) alle NFTs in Hybras Gauges ab
  (am 19.12.2026 gut 1.000, ein bis vier Anfragen).
- **Kein Quoter an der Chain:** Die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor (ihr eigener
  kleiner Quoter). Gas bezahlst du in HYPE.

Oben unter „Finden“ → „DEXe“ Hybra wählen: anlegen auf www.hybra.finance im Browser der App (mit der Wallet), hinzufügen per
Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“; ohne Tick-Spacing in DefiLlamas Daten nimmt die App den Pool
des Paars mit der meisten Liquidität). Rechner-Bot: `DEX=hybra`. Geprüft auf einer Kopie von HyperEVM mit den echten
Verträgen, Pools und Gauges von Hybra (`npm run e2e:hybra-fork`, „Position anlegen“ mit `FORK_CHAIN=999
FORK_DEXES=hybra npm run fork:anlegen`); an einer echten Position und mit echtem Geld noch nicht.

### Supernova auf Ethereum („Finden“ → „DEXe“, ab 1.39.0)

**Supernova** (supernova.xyz) ist ein ve(3,3)-DEX auf **Ethereum** auf **Algebra Integral**, gebaut wie Blackhole:
Pools nach Tick-Spacing (CL1, CL10, CL50, CL200, je ein eigener Deployer), die Gebühr setzt ein Plugin je Tausch neu,
die **Farm** des Pools zahlt **NOVA**. Am 19.12.2026 hatte Supernova 52 Farmen; bei DefiLlama (Projekt „supernova-cl“)
stehen fünf Pools, z. B. WETH/USDT, USDC/USDT und XAUt/USDT. Der Bot kann Rebalance, Compound, Nachlegen, Erhöhen,
Verringern, Abholen, „Position anlegen“ (auch aus dem Pool-Finder) und Tauschen, alles wie bei Blackhole:

- **Staken heißt Farmen:** Die Position kommt in die Farm des Pools und bleibt dabei in deinem Wallet. Die
  Handelsgebühren gehen ganz an die Voter; außerhalb der Farm verdient eine Position nichts. Eine Mindest-Stakezeit gibt
  es nicht.
- **Rebalance:** aus der Farm holen und die NOVA abholen (eine Transaktion), abziehen, NOVA tauschen, neu anlegen,
  wieder in die Farm. **Compound:** nur die NOVA abholen, die Position bleibt in der Farm.
- **NOVA hat kaum Liquidität:** Der einzige Pool von Supernova mit NOVA (NOVA/USDT CL200) hielt am 19.12.2026 nur gut
  600 $, NOVA selbst war zusammen gut 80 Tsd. $ wert. Seit 1.39.0 fragt der Bot beim Tausch der Rewards deshalb auch
  **KyberSwap und Velora** (bei jedem DEX, nicht nur Supernova): Bringt deren Weg mindestens 1 % mehr als der Pool des
  DEX (oder hat der DEX keinen), tauscht er dort. Die Freigabe gilt nur für den Betrag, die Transaktion wird vor dem
  Senden geprüft wie beim Tauschen in der Wallet (Token, Betrag, Empfänger, Mindestbetrag). Ohne Antwort der
  Aggregatoren bleibt es beim Pool des DEX.
- **Die APR bei DefiLlama ist irreführend:** DefiLlama teilt die NOVA eines Jahres durch den Wert der Liquidität in
  **einer** Tick-Spanne um den Preis (bis 85.000 %). Das bekommt nur eine Position genau so eng, solange der Preis darin
  bleibt. Der Pool-Finder rechnet daraus die NOVA am Tag (über die Liquidität am Preis, an der Chain gelesen) und zeigt
  „APR je Range“ für eine neue Position: am 19.12.2026 bei WETH/USDT mit 1.000 $ etwa 2.000 % bei ±0,5 %, 1.000 % bei
  ±1,5 %, 500 % bei ±3,5 % und 190 % bei ±10 %. Die Farmen sind klein (die NOVA eines Tages waren gut 200 $ wert):
  Schon einige tausend Dollar senken die APR stark, und der Kurs von NOVA kann schnell fallen.
- **Kein Quoter an der Chain:** Die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor (ihr
  eigener kleiner Quoter). Gas bezahlst du in ETH (am 19.12.2026 um 0,06 gwei, ein Rebalance kostet also wenige Cent).

Oben unter „Finden“ → „DEXe“ Supernova wählen: anlegen auf supernova.xyz im Browser der App (mit der Wallet), hinzufügen per
Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=supernova-cl`. Geprüft auf einer Kopie
von Ethereum mit den echten Verträgen, Pools und Farmen von Supernova (`FORK_CHAIN=1 npm run e2e:integral-fork`,
„Position anlegen“ mit `FORK_CHAIN=1 FORK_DEXES=supernova-cl FORK_DEAL=1 npm run fork:anlegen`); an einer echten
Position und mit echtem Geld noch nicht.

**USDT auf Ethereum** nimmt eine neue Freigabe nur an, wenn die alte auf 0 steht. Der Bot konnte das schon; ab 1.39.0
setzen auch „Tauschen“, „Position anlegen“ und die Vaults eine übrig gebliebene Freigabe erst auf 0.

### Alandale auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.40.0)

**Alandale** (app.alandale.xyz) ist ein ve(3,3)-DEX auf der **Robinhood Chain**, gebaut wie Nest: Pools von
**Algebra Integral** (ein Pool je Paar, die Gebühr setzt ein Plugin je Tausch neu), viele Aktien- und Meme-Token gegen
WETH oder USDG. Am 19.12.2026 hatten 67 Pools ein Gauge; bei DefiLlama (Projekt „alandale-v3“) stehen fünf, zusammen
gut 136 Tsd. $ und gut 45 Tsd. $ LUTE im Jahr (z. B. WETH/SPY mit etwa 31 %). Der Bot kann Rebalance, Compound,
Nachlegen, Erhöhen, Verringern, Abholen, „Position anlegen“ (auch aus dem Pool-Finder) und Tauschen, alles wie bei Nest:

- **Kein Staken:** Die Position bleibt in deinem Wallet und verdient **LUTE**, solange der Preis in ihrer Range liegt.
  In den Pools mit Gauge gehen die **Handelsgebühren ganz an die Voter**.
- **LUTE zählt der Server von Alandale** für die **ganze Wallet**. Die App fragt ihn (`app.alandale.xyz`, nur mit der
  Adresse der Wallet) nach dem Stand und einer Unterschrift (gilt etwa 30 Tage) und holt die LUTE damit am Vertrag von
  Alandale ab (`GaugeRewarder`, wie bei Nest). Der Bot holt sie bei jedem Rebalance und Compound ab, tauscht sie und
  zahlt sie mit ein; eine Abholung gilt für alle Alandale-Positionen der Wallet. Anders als bei Nest meldet die App dem
  Server nichts (die Seite von Alandale tut das auch nicht).
- **Web-App (iPhone):** Der Server von Alandale erlaubt keine Abfragen aus dem Browser. In der Web-App zeigt die Karte
  deshalb keine LUTE, und der Bot holt keine ab (Rebalance und Compound laufen ohne sie); die LUTE bleiben auf
  app.alandale.xyz abholbar. Die Android-App und der Rechner-Bot holen sie ab.
- **Karte:** „x LUTE (ganze Wallet) · Stand hh:mm“, „APR live“ aus dem Pool-Finder (DefiLlama, Durchschnitt des Pools).
- **Klein und schwankend:** Die Pools sind klein, LUTE kann schnell fallen. Einen Quoter hat Alandale nicht auf der
  Chain: Die App rechnet jeden Tausch mit ihrem eigenen Quoter vor. Gas bezahlst du in ETH.

Oben unter „Finden“ → „DEXe“ Alandale wählen: anlegen auf app.alandale.xyz im Browser der App (mit der Wallet), hinzufügen per
Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“). Rechner-Bot: `DEX=alandale`. Geprüft auf einer Kopie der
Robinhood Chain mit den echten Verträgen und Pools von Alandale (`npm run e2e:alandale-fork`, „Position anlegen“ mit
`FORK_CHAIN=4663 FORK_DEXES=alandale FORK_DEAL=1 npm run fork:anlegen`); die Abholung dort mit einer eigenen
Unterschrift (der Schlüssel von Alandale ist auf der Kopie ersetzt). Mit dem echten Server nur gelesen; an einer
echten Position und mit echtem Geld noch nicht.

### Weitere Chains (ab 1.8.0)

Neben den Aero-Chains kennt die App jetzt **BNB Chain, Polygon, Avalanche und Unichain** (Guthaben, Senden,
Tauschen, Positionen von Uniswap, PancakeSwap und SushiSwap, je nachdem, wer dort Verträge hat). Die Dollarpreise
kommen dort aus den Pools von Uniswap V3, Uniswap V4 (ab 1.9.0, so auch auf Unichain) und PancakeSwap V3 (auf
Ethereum, Arbitrum und Robinhood Chain zusätzlich zu Aero). Gas bezahlt man mit BNB, POL bzw. AVAX.

Was der Bot wo verwalten kann (ab 1.10.0):

| Chain | DEXe für den Bot |
|---|---|
| Base | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3 |
| Ethereum | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Supernova (neu in 1.39.0, NOVA in der Farm) |
| Arbitrum | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Camelot V3 (neu in 1.11.0) |
| OP Mainnet | Aero, Uniswap V3 und V4, SushiSwap V3 |
| Robinhood Chain | Aero, Uniswap V3 und V4 (neu in 1.10.0), up. (neu in 1.18.0), Ramses V3 (neu in 1.21.0), Fables (neu in 1.34.0), Alandale (neu in 1.40.0, LUTE für die Wallet) |
| BNB Chain | Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Thena Integral (neu in 1.13.0) |
| Polygon | Uniswap V3 und V4, SushiSwap V3, QuickSwap V3 (neu in 1.11.0) |
| Avalanche | Uniswap V3 und V4, Pharaoh V3 (neu in 1.12.0), Blackhole CLMM (neu in 1.13.0) |
| Unichain | Uniswap V3 (neu in 1.10.0) und V4 |
| Ink | Aero, Uniswap V3 und V4 (neu in 1.23.0) |
| X Layer (neu in 1.23.0, Gas in OKB) | Uniswap V3 und V4 |
| Mantle (neu in 1.24.0, Gas in MNT) | Fluxion |
| HyperEVM (neu in 1.25.0, Gas in HYPE) | Project X, HyperSwap V3, Ramses V3 (mit RAM-Rewards an der Position), Nest (neu in 1.36.0, NEST für die Wallet), KittenSwap (neu in 1.37.0, KITTEN in der Farm), Hybra (neu in 1.38.0, HYBR im Gauge) |
| Arc | Aero |

„Position anlegen“ (Tausch, Anlegen, Staken) ist mit den echten Verträgen auf Kopien der Chains geprüft (Base,
BNB Chain, Polygon, Arbitrum, Avalanche, Robinhood Chain, Unichain; Uniswap V3, PancakeSwap, SushiSwap, QuickSwap,
Camelot, Aero; seit 1.21.0 auch Ramses V3; seit 1.25.0 HyperEVM mit Project X, HyperSwap V3 und Ramses V3, seit 1.36.0 auch Nest, seit 1.37.0 KittenSwap, seit 1.38.0 Hybra, seit 1.39.0 Supernova auf Ethereum, seit 1.40.0 Alandale), ohne
echtes Geld. Project X, HyperSwap, KittenSwap, Hybra, Supernova und Alandale haben auf der Chain keinen Quoter: Die App rechnet Kurse dort mit ihrem eigenen
Quoter (siehe Ramses V3 auf der Robinhood Chain).

Solana (ab 1.21.0) ist keine Chain für den Bot: Die App hat dort eine Wallet zum Halten, Senden und Tauschen (siehe
„Solana“ unter „Wallet“). Positionen auf Orca und Raydium verwaltet ab 1.22.0 ein eigener Bot (siehe
„Solana-Positionen“), ab 1.48.0 auch auf Meteora (DLMM).

### Range und APR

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

### Auto-Compound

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

### Gewinn und Verlust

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

### Tabelle aller Transaktionen (ab 1.64.0)

Seite „Verlauf“ → „Alle Transaktionen als Tabelle“: Die App schreibt zu jeder Transaktion, die sie sendet, Datum,
Chain, Vorgang, Token, Menge, Dollar-Kurs, Wert und Netzwerkgebühr auf, gelesen von der Chain, auch auf Solana und für
Webseiten im Browser der App. „Als Tabelle speichern“ macht daraus eine CSV-Datei für Excel, LibreOffice oder ein
Steuerprogramm, je Jahr oder alles. Trades auf Hyperliquid stehen nicht darin, und Transaktionen von vor 1.64.0 auch
nicht. Die Tabelle ist keine Steuerberatung. Ab 1.69.0 steht in der letzten Spalte der Euro-Kurs des Tages.

### Steuer-Übersicht (ab 1.69.0)

Seite „Verlauf“ → „Steuer-Übersicht“: rechnet aus denselben Transaktionen das Jahr in Euro zusammen.

- **Gewinne**, getrennt nach „bis 1 Jahr gehalten“ und „über 1 Jahr gehalten“ (in Deutschland steuerfrei), dazu der Teil aus Positionen;
  **Erträge** (Gebühren, Rewards, Zinsen) mit dem Wert am Tag, an dem sie kamen; **Netzwerkgebühren**. Darunter, ob die Freigrenzen
  (1.000 € für Verkäufe, 256 € für Erträge) erreicht sind.
- **So wird gerechnet:** Zuerst gekauft gilt als zuerst verkauft (FIFO), über alle Chains; ETH und WETH sind derselbe Token. Jeder Tausch ist ein
  Verkauf, auch der beim Rebalance. Positionen vorsichtig: Einzahlen verkauft beide Token, Entnehmen kauft sie neu; Gewinn ist, was über das
  Eingezahlte hinaus zurückkommt, ein Verlust zählt erst beim Auflösen.
- **Was die App nicht wissen kann, rät sie nicht:** Token, deren Kauf sie nicht kennt (vorher gekauft oder von außen eingezahlt), stehen getrennt
  mit „Kaufkurs eintragen“, unklare Vorgänge unter „bitte selbst prüfen“. Für Vorgänge von vor 1.69.0 gilt ein Euro-Kurs, den du je Jahr
  einstellen kannst; neuere haben den des Tages (aus den Pools des EURC auf Base).
- „Steuer-Tabelle speichern“ schreibt jeden Verkauf mit Kaufdatum, Kosten und Gewinn in eine CSV-Datei.

Das ist eine Rechenhilfe, keine Steuerberatung. Wie Positionen in Pools besteuert werden, ist nicht abschließend geklärt.

### Tagesbericht und Wächter (ab 1.64.0)

Optionen → „Tagesbericht und Wächter“:

- **Tagesbericht:** einmal am Tag eine Meldung (auch über Telegram), ohne Wahl um 20 Uhr: Ergebnis der letzten 24 Stunden,
  verdiente Gebühren und Rewards, wie viele Positionen in der Range sind, was der Bot getan hat und was auf dich
  wartet. Nur bei eingeschaltetem Bot. Abschaltbar.
- **Wächter (nur Android):** Ist das Handy aus, ohne Netz oder die App von Android beendet, kann sie dich nicht selbst
  warnen. Ein Dienst wie healthchecks.io kann es: Dort kostenlos einen „Check“ anlegen (Period 30 Minuten, Grace 30
  Minuten) und seine Adresse eintragen. Solange der Bot läuft, ruft die App sie regelmäßig auf; bleibt der Anruf aus,
  schreibt dir der Dienst. Er erfährt nichts über Wallet oder Positionen, nur dass angerufen wurde. „Speichern und
  Wächter testen“ prüft es sofort.

### Alle Positionen auflösen (ab 1.64.0)

Der Knopf „Alle Positionen auflösen“ holt jede Position auf jeder Chain ins Wallet, nach einer Bestätigung mit
Fingerabdruck/PIN, wahlweise alles in Dollar getauscht oder die Token, wie sie kommen. Er ist für den Fall gedacht, dass du schnell raus willst.
Er wirkt nur auf Liquiditätspositionen; der Not-Aus im Reiter „Bots“ hält nur die Bots an.

### Benachrichtigungen

Die App meldet sich auf dem Handy, auch wenn sie geschlossen ist:

| Titel | Wann |
|---|---|
| ⚠️ Außerhalb der Range · WETH/USDC #12 · Base | Der Preis hat die Range verlassen. |
| 🔄 Rebalance startet · … | Der Bot fängt an, die Position neu aufzustellen. |
| ✅ Rebalanced · WETH/USDC #13 (vorher #12) · Base | Fertig, mit der neuen Range und dem Rest im Wallet. |
| 🔁 Compound startet / ✅ Compound fertig · … | Erträge werden wieder eingezahlt. |
| ❌ Angehalten · … / ⚠️ Achtung · … | Etwas klappt nicht, z. B. kein Gas mehr. |

Dafür braucht die App die Erlaubnis für Benachrichtigungen. Sie fragt danach, sobald du den Bot einschaltest
oder eine Position auf „Automatisch“ stellst. Fehlt die Erlaubnis, steht auf der Übersicht ein Hinweis mit
dem Knopf „Benachrichtigungen erlauben“. Ob alles klappt, zeigt Einstellungen → „Test-Benachrichtigung
senden“. Telegram brauchst du dafür nicht; wer es einrichtet, bekommt dieselben Meldungen zusätzlich dort.

### Rewards bei Merkl: anzeigen und abholen (ab 1.59.0)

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

### Wallet: Guthaben, Empfangen, Senden, Tauschen (ab 1.4.0)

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
  verglichenen Wege mit ihrem Gas. Gewählt wird der Weg, der **nach Abzug des Gases** am meisten bringt; bringt ein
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
  und Avalanche; sonst und ohne Antwort tauscht die App direkt im Pool. **Ab 1.17.0** tauscht sie dort, wo es keinen
  Aggregator gibt (Robinhood Chain), auch in **zwei Schritten** über WETH oder einen Stablecoin, z. B. ETH → USDG →
  NVDA, jeweils im besten Pool von Aero, Uniswap V3 oder V4. Das sind zwei Transaktionen. Der zweite Schritt geht
  nur raus, wenn er das bestätigte Minimum noch bringt; sonst bleibt der Zwischen-Token im Wallet, und die App sagt
  es.
- **Logos** (ab 1.7.1): Token (ETH, USDC, USDT, DAI, EURC, cbBTC, WBTC, AERO, CAKE, UNI, OP, ARB, XRP und weitere),
  Chains (Base, Ethereum, Arbitrum, OP Mainnet, Ink, Robinhood Chain, Arc und die übrigen Chains des Pool-Finders) und
  DEXe (Aero, Uniswap, PancakeSwap …) stehen in der Wallet (mit kleinem Chain-Logo am Token), bei den Positionen, im
  Pool-Finder, in der Bridge und unter „DEXe“. Rund 400 Logos sind in der App enthalten. Ab 1.8.0 holt die App
  fehlende Logos nach der **Adresse des Tokens** (so auch für Token wie „O“) bzw. für Chains und Protokolle bei
  DefiLlama (llamao.fi), SmolDapp/Trust Wallet (GitHub), CoinGecko und Relay und speichert sie auf dem Handy. Ein
  Token ohne Logo bekommt ein Zeichen (Ξ, $, ₮, ◈, €, ₿) oder seinen Anfangsbuchstaben.
- **Letzte Transaktionen** (ab 1.7.0): Überweisungen, Tausche, Bridges und neue Positionen aus der App mit Status;
  antippen öffnet den Block-Explorer. Sie liegen nur auf dem Handy (höchstens 50).

### Mehrere Konten, neue Wallet, Adressbuch, Scanner (ab 2.0.0)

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

### Solana: Wallet, Senden, Tauschen (ab 1.21.0)

Neben der Wallet für die EVM-Chains hat die App eine **Solana-Wallet**. Auf Solana werden viele tokenisierte ETFs
gehandelt, die es auf den anderen Chains kaum gibt (Nasdaq xStock QQQx mit 2,3 Mio. $ Liquidität, SPYx, GLDx …).

- **Einrichten:** Übersicht → Karte „Solana“ → **„Solana-Wallet einrichten“**. Drei Wege:
  - aus der **Seed-Phrase** (dieselben Wörter wie bei MetaMask oder Phantom; die App leitet das Konto ab wie Phantom,
    m/44′/501′/n′/0′, „Konto Nr.“ wie dort Konto 1, 2 …; „Adresse anzeigen“ zeigt vorher, welches Konto es wird),
  - mit dem **privaten Schlüssel** aus Phantom oder Solflare (Base58; auch die Liste aus 64 Zahlen von solana-keygen),
  - **neu** (eine leere Wallet; danach den Schlüssel sichern).

  Wer die Wallet der App aus einer Seed-Phrase einrichtet, bekommt das Solana-Konto mit derselben Nummer gleich mit.
  Der Schlüssel liegt verschlüsselt im selben Tresor wie der der EVM-Wallet (Android-Keystore bzw. Tresor der
  Web-App); die Seed-Phrase wird nicht gespeichert. Unter „Mehr“: **„Schlüssel anzeigen“** (nach Fingerabdruck/PIN,
  zum Import in Phantom oder Solflare) und „Solana-Wallet entfernen“ (das Geld bleibt auf der Adresse).
- **Guthaben:** SOL und alle Token, auch Token-2022 wie die xStocks, mit Namen, Logo und Dollarwert (von Jupiter).
  Token, die Jupiter nicht geprüft hat, tragen „nicht geprüft“. Der Wert zählt im Gesamtguthaben mit (Aufteilung
  „Solana“).
- **Empfangen:** Adresse als QR-Code. Nur für SOL und Solana-Token; von einer EVM-Chain kommt Geld nur über die
  Bridge hierher (siehe unten).
- **Senden:** SOL oder einen Token an eine Solana-Adresse. Die App lehnt die eigene Adresse ab, warnt bei einer
  Programmadresse (z. B. einem Multisig-Tresor), legt das Token-Konto des Empfängers an, wenn es fehlt (etwa
  0,002 SOL), und simuliert die Überweisung. Erst danach zeigt sie Betrag und Gebühr, und nach „Senden“ und
  Fingerabdruck/PIN wird signiert.
- **Tauschen** (Reiter „Swap“ → „Solana“, oder „Tauschen“ an der Solana-Karte): „Von“ ein Token der Wallet, „Zu“ ein
  bekannter Token oder einer aus der Suche (Name, Symbol, Adresse), Betrag, höchste Slippage (0,1 bis 3 %, Standard
  0,5 %). **„Angebote holen“** fragt gleichzeitig **Jupiter** (Aggregator über die meisten DEXe von Solana: Orca,
  Raydium, Meteora …), **Raydium** (eigener Router) und **Relay**. Das Angebot mit den meisten Token gewinnt, die
  anderen stehen zum Vergleich darunter, auch mit dem Grund, wenn eine Quelle keinen Weg hat. Ein Angebot gilt 30
  Sekunden, danach rechnet die App neu.
- **Geprüft vor dem Signieren** (Senden, Tauschen und Bridge): Die Transaktion muss von dieser Wallet bezahlt werden,
  darf keine weitere Unterschrift brauchen und nur die bekannten Programme ihrer Quelle aufrufen (System, Token,
  Token-2022, Token-Konten, Compute-Budget, Memo und den Router der Quelle; die Gebühr für schnellere Aufnahme
  höchstens 0,001 SOL). Dann simuliert die App sie an der Chain: Danach dürfen die Konten der Wallet höchstens den
  Betrag (plus Gebühr und neue Token-Konten) weniger haben, beim Tausch mindestens das Minimum mehr, und kein
  Token-Konto darf einen neuen Bevollmächtigten oder Besitzer bekommen. Sonst lehnt sie ab.
- **ETF oder Aktie auf Solana kaufen:** Unter „Finden“ → „ETFs, Aktien“ hat jeder Token mit Liquidität auf Solana den Knopf **„Auf
  Solana kaufen“**; er öffnet den Tausch mit dem Token als Ziel.
- **Fonds ohne Pool: Händler (ab 1.69.0).** 152 Fonds und Metalle, die auf Solana keinen brauchbaren Pool haben, verkaufen Händler zu einem festen Preis,
  darunter der **Welt-ETF VTx**, SPYon, TLTon und SGOVon (hin und zurück meist 0,3 %, VTx 0,85 %, gemessen am 24.12.2026). Auf der Karte steht „Solana:
  Händler“. 55 davon (z. B. AIQon, BOTZon) handeln nur zu den Zeiten der US-Börse, Mo–Fr etwa 15:30 bis 22 Uhr. Die Händler zählen beim
  Tausch auf Solana überall als vierte Quelle mit, also auch dort, wo sie besser sind als die Pools. „Kostet etwa …“ steht groß vor dem Tausch.
  Ein Händlergeschäft hat zwei Unterschriften, der Händler zahlt die Gebühr des Netzes. Die App unterschreibt nur, wenn die Wallet in der
  Transaktion genau in zwei Anweisungen vorkommt (Konto für den neuen Token anlegen, und der Handel mit genau diesen Beträgen), und simuliert
  sie vorher. Kommt das Geschäft nicht zustande, geht nichts ab.

- **Dollar verzinsen (ab 1.61.0):** Liegen mindestens 20 $ in USDC, USDT oder USDG in der Solana-Wallet, zeigt die Karte,
  was **Jupiter Lend** dafür zahlt (am 22.12.2026: USDG 6,3 %, USDC 4,2 %, USDT 3,3 % im Jahr). „Verzinsen“ öffnet den
  Tausch in den Anteil (jlUSDC …), der jeden Tag etwas mehr wert wird. Hinein und zurück geht es genau zum Wert des
  Anteils; live geprüft mit 100 und 20.000 $ in beide Richtungen. Die Übersicht nennt, wie viel gerade sofort abhebbar
  ist. Es bleibt ein Kreditmarkt: Ein Fehler im Vertrag oder ein Ausfall von Schuldnern kann Geld kosten. Ab 1.62.0
  kann der **Zins-Optimierer** das von selbst (Reiter Bots, Chain „Solana“).
- **SOL staken (ab 1.60.0):** Untätiges SOL kann die Staking-Rewards verdienen, etwa 5 % im Jahr. Die Solana-Karte zeigt
  den besten Ertrag und unter **„SOL staken“** die größten Staking-Token (JitoSOL, BNSOL, JupSOL, mSOL, PSOL, bSOL) mit
  Ertrag (Schnitt der letzten 30 Tage laut DefiLlama) und gestakter Summe. „Tauschen“ öffnet den Tausch SOL → Token.
  Die Menge im Wallet bleibt gleich, der Token wird gegenüber SOL jeden Tag etwas mehr wert. Zurück geht es jederzeit mit
  einem Tausch, ohne Wartezeit. Risiken: der Kurs von SOL, ein Fehler im Vertrag des Anbieters, und bei großem Andrang
  kann der Token kurz unter seinem Wert handeln.

Positionen auf Orca, Raydium und (ab 1.48.0) Meteora: siehe nächsten Abschnitt.
Die NFTs der Positionen stehen nicht in der Token-Liste der Karte (ab 1.22.0); sie zeigt „In Positionen“. Gelesen wird über
solana-rpc.publicnode.com (in der Android-App als Ausweich auch api.mainnet-beta.solana.com, das Anfragen aus dem
Browser ablehnt); Namen, Preise und Logos kommen von Jupiter. Die Web-App für das iPhone kann dasselbe.

### Solana-Positionen: Orca, Raydium und Meteora (ab 1.22.0, Meteora ab 1.48.0)

Positionen mit konzentrierter Liquidität auf Solana, in den Pools von **Orca** (Whirlpools) und **Raydium** (CLMM).
Dort liegt ein großer Teil der Liquidität der xStocks: QQQx/USDC bei Raydium mit rund 2,3 Mio. $, GLDx und SPYx bei
Orca. Sie stehen im Reiter „Positionen“ nach denen der EVM-Chains.

**Neu in 1.68.0: gleich aufgebaut wie die EVM-Positionen.** Die Karte einer Solana-Position besteht aus denselben Teilen:

- **Wert und „APR live“** mit dem Ertrag pro Tag (0 außerhalb der Range), Gewinn/Verlust, offene Gebühren.
- **Range** als Balken mit dem Preis darin und der Range des nächsten Rebalance; **„Range & APR“** öffnet dasselbe Formular: automatisch oder
  **von Hand, unten und oben verschieden weit**, dazu je Breite die APR und was nach den Rebalances bleibt.
- **„Erhöhen“, „Verringern“, „Abholen“**, der **Modus** (Aus, Nur beobachten, Automatisch), Auto-Compound mit **„Jetzt compounden“**,
  „Zusammensetzung des Werts“, Verlauf, „Jetzt neu aufstellen“, „Einstellungen“ (Auto-Compound, Wartezeit), „Schutz“, „Auflösen“, „Entfernen“.
- **„Nur beobachten“ meldet** jetzt auch auf Solana, wenn eine Position aus der Range ist (einmal, nach der Wartezeit). „Aus“ lässt sie in Ruhe.

**Anlegen (neu in 1.68.0)** geht wie bei den EVM-Pools:

- **Beide Token** mit Betrag und je eigenen Knöpfen **25 %, 50 %, 75 %, Max** vom Guthaben, grau, wo nichts im Wallet liegt (auch bei „Erhöhen“, beim Anlegen und Erhöhen auf den
  EVM-Chains und beim Einzahlen in Vaults). „Max“ lässt bei SOL übrig, was Miete und Gebühren brauchen.
- **Range:** ±0,5, ±1,5, ±3,5, ±10 %, ein freies Feld „± Prozent“ oder „Automatisch“, darunter die Preise, bei denen sie endet.
- **Erwartete APR für deinen Betrag**, nicht mehr immer für 1.000 $.
- **„Was es kostet“, vor dem Anlegen und aus dem Pool gelesen:** Fehlt dem Pool für die Range ein Tick- oder Bin-Array, steht groß da, was es
  kostet, wie viel Prozent deines Einsatzes das sind und dass es nicht zurückkommt. Oft reicht eine etwas andere Range. Die Miete der Position
  kommt beim Auflösen zurück. Reicht das SOL im Wallet nicht, steht es da, bevor du tippst.

- **Seite „DEXe“ (ab 1.24.1):** Orca und Raydium haben dort eigene Kacheln (Chain Solana, Zahl deiner Positionen) mit
  einer Karte: Seite des DEX (öffnet sich ohne die Wallet der App), was eine Position dort tut, „Pools im Finder“
  (Chain Solana und der DEX vorgewählt) und Hinzufügen einer bestehenden Position über ihre Adresse.
- **Anlegen:** Im **Pool-Finder** („Finden“, ab 1.23.0; Chain „Solana“) stehen die Pools von Orca und die
  konzentrierten Pools von Raydium aus DefiLlama; **„Im Bot anlegen“** zeigt die Pools des Paars bei diesem DEX (der
  aus dem Finder zuerst, markiert). Oder „Finden“ → „ETFs, Aktien“ → beim Token **„Pools auf Solana“**. Die App fragt Raydium und Orca nach den
  Pools des Tokens (ab 1.000 $ Liquidität, die größten zuerst, mit Gebühr, TVL und APR der letzten 24 Stunden). Bei
  einem Pool **„Anlegen“**: Beträge, Range (siehe oben) und
  wahlweise „Automatisch rebalancen und Erträge einzahlen“. Der Bot tauscht den passenden Teil in den anderen Token
  (über Jupiter, Raydium oder Relay wie beim Tauschen), legt die Position an und zahlt ein. Kosten: Gebühren und die
  Miete der Position (Raydium 0,003, Orca 0,005, Meteora 0,02 SOL, kommt beim Auflösen zurück); fehlt ein Tick- oder Bin-Array für die Range,
  kostet es einmalig etwa 0,027 SOL (bleibt im Pool, kommt nicht zurück; bei Orca meist weniger). Der Bot liest die Miete
  an der Chain und rechnet sie beim Tausch und Einzahlen mit ein.
- **Vorhandene Positionen:** Beim ersten Start mit einer Solana-Wallet sucht die App in ihr die Positionen von Orca
  und Raydium (deren NFTs) und ab 1.53.0 die von Meteora (siehe unten) und übernimmt sie im Modus „Nur beobachten“; ab 1.25.0 bei jedem Start (von Hand
  entfernte bleiben draußen). Später: **„Positionen der Solana-Wallet suchen“**, oder die Adresse der Position bzw.
  ihres NFTs eintragen (steht auf orca.so bzw. raydium.io bei der Position) und **„Hinzufügen“**. In der Web-App
  liefert der Solana-Knoten die Token-Konten nicht; dort fragt die App ab 1.25.0 Jupiter nach den Token der Wallet.
- **Modus:** „Nur beobachten“ (Standard), „Aus“ (ab 1.68.0) oder **„Automatisch“** (mit Rückfrage; nur auf einem Gerät einschalten).
  Automatisch rebalanced der Bot, wenn der Preis länger als die **Wartezeit** außerhalb der Range liegt (ab 1.58.0 je
  Position einstellbar, neue 30 Sekunden; vorher fest 10 Minuten, die bestehende automatische Positionen behalten):
  Er zieht alles ab (mit
  Gebühren und Rewards), tauscht ins Verhältnis einer neuen Range um den Preis (Breite wie unter „Range“
  eingestellt) und zahlt wieder ein. Bei **Orca** bleibt es dieselbe Position (dasselbe NFT, nur die Range wird
  verschoben), bei **Raydium** schließt er sie und legt eine neue an (neues NFT). Die Erträge zahlt er automatisch
  wieder ein, sobald es sich lohnt (siehe unten), oder nach festen Stunden (ab 1 $), oder nie. Rewards in anderen Token als denen des Paars (z. B. ORCA,
  RAY oder ein Token des Projekts) tauscht er ab 1.53.0 bei Rebalance und Compound in den Token des Paars, von dem
  gerade weniger da ist (über Jupiter, Raydium oder Relay wie beim Tauschen), und zahlt sie mit ein. Ein Reward unter
  1 $, ohne Preis bei Jupiter oder ohne Weg zum Tauschen bleibt im Wallet; der Verlauf der Position nennt den Grund.
  „Abholen“ und „Auflösen“ lassen die Rewards wie bisher im Wallet.
- **Knöpfe an der Karte:** „Abholen“ (Gebühren und Rewards ins Wallet), „Jetzt neu aufstellen“ (sofort, auch in „Nur
  beobachten“), „Auflösen“ (alles abziehen und die Position schließen; Token und Miete kommen ins Wallet, ab 1.58.0
  auf Wunsch gleich alles in einem der beiden Token), „Schutz“ (Positions-Schutz, ab 1.58.0) und „Entfernen“ (nur aus der App);
  „Auf Orca“ bzw. „Auf Raydium“ und „Solscan“ stehen unter „Zusammensetzung des Werts“.
- **Geprüft vor dem Signieren:** Jede Transaktion ruft nur Orca bzw. Raydium, Token, Token-2022, Token-Konten,
  System, Compute-Budget und Memo auf, und die App simuliert sie vorher: Die Konten der Wallet bleiben ihre, und es
  geht höchstens ab, was der Schritt braucht (dazu Gebühren und Miete, zusammen höchstens 0,1 SOL). Beim Abziehen
  gelten Mindestbeträge (was bei ±0,5 % Preis herauskäme), beim Einzahlen Höchstbeträge. Token mit einem Programm
  im Transfer-Hook nimmt die App nicht (die xStocks haben den Hook ohne Programm); eine Transfergebühr ab 1.66.3 bis 3 %,
  vorher gar nicht.
- **Token mit Faktor (ab 1.47.0):** Die xStocks sind Token-2022 mit „Scaled UI Amount“: Die angezeigte Menge ist die
  Menge an der Chain mal einem Faktor, den der Emittent setzt (etwa für Dividenden; SPYx am 19.12.2026 ≈ 1,0098).
  Positionen (Mengen, Preis und Range), Rewards und der Tausch zeigen seit 1.47.0 die angezeigte Menge wie Phantom
  und Jupiter; vorher wichen sie um diesen Faktor ab (knapp 1 %). Dollarwerte rechnet die App mit Jupiters Preis je
  angezeigtem Token. Plant der Emittent einen neuen Faktor, gilt er ab dem Zeitpunkt, den der Token nennt.
- **Abstürze:** Jeder Schritt (Abziehen, Tauschen, Einzahlen) wird vor dem Senden gespeichert. Nach einem Neustart
  prüft die App an der Chain, ob die letzte Transaktion angekommen ist, und macht dort weiter, ohne etwas doppelt zu
  senden. Scheitert ein Schritt, versucht sie es nach 5, 15, 30 und 60 Minuten wieder. „Abbrechen“ an der Karte
  beendet einen laufenden Vorgang; was schon abgezogen ist, liegt dann im Wallet.
- Der Bot prüft die Solana-Positionen nach jeder Prüfung der Positionen auf den EVM-Chains: auf Android im
  Hintergrund, in der Web-App nur, solange sie offen ist. „Wallet entfernen“ und „Solana-Wallet entfernen“ nehmen
  sie aus der App (auf der Chain bleiben sie).

- **Erhöhen und Verringern:** An der Karte einer Solana-Position „Erhöhen“ (Beträge je Token, 25/50/75 %/Max; ein Token
  allein wird ins Verhältnis getauscht) und „Verringern“ (10, 25, 50, 75 oder 100 %; 100 % schließt die Position).
- **Genau abgerechnet:** Der Bot bucht jede Transaktion mit den Änderungen aus ihrer Simulation, gespeichert vor dem
  Senden. Nach einem Absturz oder wenn ein Knoten eine Signatur nicht mehr kennt, entscheidet der Zustand an der Chain,
  ob sie angekommen ist; nichts geht doppelt raus. Bleibt nach dem Einzahlen mehr als 0,5 % übrig, tauscht er den Rest
  und legt ihn nach (höchstens zweimal). Sperrt Raydium an einem Pool Abziehen oder Einzahlen, wartet der Bot und sagt
  warum.

**Neu in 1.58.0: Solana-Positionen können jetzt fast alles, was der Bot auf den EVM-Chains kann** (Orca, Raydium und
Meteora):

- **Wartezeit** je Position (in Sekunden, unter „Einstellungen“). Kommt der Preis vorher zurück, passiert nichts.
- **Tageslimit:** Das Limit für Rebalances in 24 Stunden (Optionen → „Bot und Telegram“, Standard 6) gilt je
  Solana-Position. Ist es erreicht, wartet der Bot, meldet es einmal und nennt es an der Karte. „Jetzt neu aufstellen“
  geht immer.
- **„Range & APR“** (Knopf an der Karte): je Breite die APR, solange der Preis in der Range liegt, und **Netto**,
  was nach den Verlusten durch Rebalances bleibt (wie auf den EVM-Chains, siehe „Welche Breite lohnt sich?“), dazu die
  Rebalances im Jahr. Die Gebühren des letzten Tages kommen von Orca bzw. Raydium **abzüglich des Anteils des
  Protokolls** (Orca 13 %, Raydium 16 %), bei Meteora aus dem Volumen des Pools; die Schwankung aus den Stundenkursen
  des Pools der letzten 7 Tage (GeckoTerminal, sonst Hyperliquid). Auch die „APR 24 h“ in der Auswahl der Pools zählt
  seitdem nur, was die Positionen bekommen; vorher war sie bei Orca und Raydium zu hoch.
- **Range „automatisch“:** Bei jedem Rebalance nimmt der Bot die Breite mit der besten Netto-APR (±0,5 bis ±20 %).
  Sind die Zahlen gerade nicht bekannt, nimmt er die eingestellte.
- **Compound „automatisch“** (Standard für neue Positionen; 24 Stunden sind einmalig darauf umgestellt, andere Stunden
  und „aus“ bleiben): Er zahlt die Erträge ein, wenn sie √(2 · Kosten · Wert) erreichen, frühestens 4 Stunden nach dem
  letzten Mal. Er rechnet mit 0,0005 SOL je Compound (wenige Cent), deshalb lohnt es sich oft früh.
- **Wenig SOL:** Fehlt SOL für Gebühren oder die Miete eines Tick-Arrays, kauft der Bot es bei Rebalance und Compound
  aus dem abgezogenen Geld nach (höchstens 10 % davon, etwa 0,035 SOL mehr als gerade nötig). Geht das nicht, **wartet**
  er, statt Fehler zu zählen: eine Meldung, „Zur Bridge“ an der Karte, neuer Blick alle 5 Minuten.
- **APR an der Karte (ab 1.69.0 auch ohne GeckoTerminal):** Nennt GeckoTerminal den Umsatz des Pools nicht, nimmt die App den von DexScreener. Antwortet
  keiner, steht dort „–“ mit dem Grund statt „…“; nach einer Stunde zählt, was die Position selbst verdient hat („APR gemessen“). Dieselbe Regel gilt für
  die Karten der EVM-Chains.
- **Wenn Jupiter nicht antwortet (ab 1.69.0):** Namen und Logos bleiben, der Kurs kommt von DexScreener, sonst gilt der letzte mit Uhrzeit („Kurse von
  14:02“). Ein volles Wallet zeigt nie „0,00 $“. Bots handeln nie nach einem solchen Ersatzkurs, sie warten.
- **Positions-Schutz:** „Schutz“ an der Karte (oder im Reiter Bots) löst auch eine Solana-Position auf, wenn der Kurs
  eines ihrer Token eine Grenze erreicht, und tauscht auf Wunsch alles in den anderen. Läuft gerade ein Rebalance, legt
  der Bot keine neue Position mehr an. Der Tausch unterbleibt, wenn er mehr als 5 % unter dem Marktkurs läge. **Ab 1.69.0** auch als
  **Verlust-Stop** (siehe Bots), und „Auflösen“ sowie „Alle Positionen auflösen“ tauschen auf Wunsch auch Paare ohne Dollar-Token in USDC.
- **Sparplan, Kurs-Order und Gas-Wächter (ab 1.61.0)** und **Zins-Optimierer (ab 1.62.0)** laufen auch auf Solana,
  siehe den Abschnitt „… auf Solana“ unter Bots.
- **Pool-Wechsler (ab 1.62.0):** zieht auch Solana-Positionen um, zwischen Orca, Raydium und Meteora, siehe
  „Pool-Wechsler“ im Abschnitt Bots.

**Meteora (DLMM, ab 1.48.0):** Meteora verteilt die Liquidität nicht auf Ticks, sondern auf **Bins** mit festem
Preisschritt (Bin-Schritt 1 = 0,01 %, 20 = 0,2 %); die Gebühr steigt, wenn der Kurs stark schwankt. Ein Tausch in
deinen Bins geht zum Preis des Bins, die Position wechselt dabei nur den Token.

- **Wo:** Kachel und Karte „Meteora“ unter „DEXe“, Pools im Pool-Finder (Chain Solana, Protokoll Meteora) und beim
  ETF-Token unter „Pools auf Solana“ (die App findet die Paare über Jupiter, mit Reserven, TVL und Gebühr).
- **APR je Range (ab 1.49.0):** Die Karten im Pool-Finder zeigen wie bei allen anderen DEXen die Tabelle für ±0,5 %,
  ±1,5 %, ±3,5 % und ±10 %, mit einer Zeile „Bins“: so viele Bins legt der Bot für die Breite an, und dafür gilt die APR.
- **Anlegen und Einzahlen:** wie bei Orca und Raydium. Der Bot zahlt jeden Token gleichmäßig in seine Seite der Range
  ein („Spot“): den ersten Token in die Bins über dem Preis, den zweiten in die darunter, den Bin am Preis mit beiden.
  Eine Position umfasst höchstens **69 Bins** (bei Bin-Schritt 1 sind das ±0,34 %, bei 20 etwa ±7 %); eine breitere
  Range kürzt der Bot darauf. Kosten: die Miete des Positionskontos (etwa 0,02 SOL, kommt beim Auflösen zurück) und,
  wenn im Pool ein Bin-Array für die Range fehlt, einmalig etwa 0,026 SOL (kommt nicht zurück).
- **Rebalance:** Der Bot zieht alles ab, holt Gebühren und Rewards, schließt das Konto der Position (die Miete kommt
  zurück), tauscht ins Verhältnis und öffnet ein neues Konto um den Preis. Die Position bekommt dabei eine neue
  Adresse; die App führt sie unter der neuen weiter. Compound, Abholen, Erhöhen, Verringern und Auflösen wie oben.
- **Vorhandene Positionen (ab 1.53.0 auch über die Suche):** Meteora-Positionen sind kein NFT, und der Solana-Knoten
  der App nennt die Konten eines Programms nicht. Die Suche der Wallet liest deshalb ihre Transaktionen einzeln und
  nimmt die Positionskonten von Meteora, die der Wallet gehören. Der Knoten gibt eine Transaktion je Anfrage: Beim
  ersten Mal liest die App 150 je Suche (etwa eine halbe Minute) und macht beim nächsten Start weiter; danach liest
  sie zuerst die neuen. Ab 1.53.0 blättert sie bei Wallets mit mehr als 1.000 Transaktionen Seite für Seite bis zur
  ersten zurück (vorher nur die neuesten 1.000), und kamen zwischen zwei Suchen mehr als 1.000 neue dazu, liest sie
  auch die Lücke. Oder hinzufügen über die **Adresse der Position** (auf app.meteora.ag
  bei der Position) unter „DEXe“ → Meteora oder im Reiter „Positionen“.
- **Geprüft vor dem Signieren:** wie oben, zusätzlich darf jede Transaktion das Programm von Meteora aufrufen. Das
  Abziehen kennt bei Meteora keine Mindestbeträge an der Chain; die App simuliert es vorher und zeigt, was
  herauskommt.


### Bridge (Reiter „Swap“ → „Bridge“, ab 1.8.0)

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
  Solana prüft und simuliert die App wie einen Tausch (siehe „Solana“).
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

### HyperCore: Token in der Wallet, Bridge, Perps-Konto, Tauschen, große Blöcke (ab 1.27.0)

HyperCore ist Hyperliquids eigene Chain unter HyperEVM: Dort liegen die Konten der Börse Hyperliquid (Spot und
Perps). Deine Adresse (0x…) gilt auf beiden; das Guthaben auf HyperCore sieht man auf HyperEVM aber nicht.

- **Jupiter (Solana), ab 1.70.2:** Kurse, Guthaben und Tausche auf Solana kommen vor allem von Jupiter. Der freie Zugang ohne Schlüssel soll abgeschaltet werden (Datum offen). Unter
  **Optionen → Jupiter (Solana)** trägst du einen kostenlosen Schlüssel von portal.jup.ag ein; die App prüft ihn vor dem Speichern. Ohne Schlüssel läuft alles weiter: Ist der alte Zugang
  zu, nimmt die App von selbst den neuen, der ohne Schlüssel nur etwa eine Anfrage alle zwei Sekunden erlaubt. Der Schlüssel darf nur Jupiter fragen, nie über Geld verfügen.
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

### Bots (Reiter „Bots“, ab 1.15.0)

Neben dem Bot für die Positionen hat die App neun Bots (ab 1.54.0; bis 1.15.2 fünf), die selbstständig handeln können. Ab 1.16.0
steht bei jeder Vorlage zugeklappt „So arbeitet er“ (wann er handelt, was er tut, wie er sich schützt, ein Beispiel,
für wen er passt), auf jeder Bot-Karte „Was er tut“ in Sätzen mit seinen Einstellungen und der Verbrauch der Limits
von heute; „Passt zu dir“ empfiehlt Bots nach deinem Wallet (Position ohne Schutz, untätige Stablecoins, wenig Gas). **Jeder neue Bot startet im
Testmodus:** Er rechnet alles mit echten Kursen durch und schreibt in seinen Verlauf, was er getan hätte („Test,
nichts gesendet“), sendet aber nichts. Handeln lässt du ihn erst, wenn du unter „Bearbeiten“ den Modus änderst:

- **Testmodus:** nur durchrechnen.
- **Vorher fragen:** Der Bot schlägt jede Aktion vor (Benachrichtigung, Hinweis auf der Übersicht, Punkt am Reiter).
  Unter „Bots“ stehen die Vorschläge mit „Ausführen“ (Fingerabdruck/PIN) und „Verwerfen“. Ein Vorschlag gilt eine
  Stunde; beim Ausführen rechnet der Bot mit den Kursen von dann neu.
- **Automatisch:** Der Bot handelt allein, aber nur innerhalb seiner Limits. Das bestätigst du einmal mit
  Fingerabdruck/PIN.

**Keine doppelte Aktion (ab 1.51.0):** Vor jeder Aktion mit echtem Geld merkt sich der Bot sie mit der Nonce der Wallet.
Wird die App mittendrin beendet oder kommt keine Bestätigung, prüft er beim nächsten Blick zuerst die Nonce: unverändert
heißt nichts gesendet (er macht normal weiter), eine offene Transaktion heißt warten (bis zu 30 Minuten), eine neue
Nonce heißt wahrscheinlich ausgeführt. Dann meldet er „Unklar, ob … ausgeführt wurde“, zählt die Aktion fürs Tageslimit
und macht sie nicht sofort noch einmal (ein Sparplan nimmt seinen nächsten Termin, die anderen warten 30 Minuten). Im
Verlauf der Wallet siehst du, ob sie durchging.

| Bot | Was er tut |
|---|---|
| **Zins-Optimierer** | parkt einen Token, der im Wallet herumliegt (z. B. USDC), im Vault mit dem besten Zins, in den die App einzahlen kann (Vault-Finder, mindestens 14 Tage Daten, wählbare Mindest-TVL, Standard 1 Mio. $). Er wechselt, wenn ein anderer Vault einen Tag lang klar mehr bringt (Standard 1 Prozentpunkt) und der Mehrertrag eines Monats das Gas des Wechsels mindestens dreimal deckt. „Bleibt im Wallet“ hält einen Betrag zurück. Ohne „Reward-APY mitzählen“ zählt nur der Grundzins. Ab 1.30.1 zeigt die Karte Vault, Protokoll, TVL, Eingezahlt, Wert jetzt, APR und Zinsen bisher (auch über Wechsel hinweg); er zählt und bewegt nur seine eigenen Anteile am Vault und lässt das freie Geld eines Portfolio-Traders in Ruhe. **Ab 1.53.0:** Ein Wechsel bewegt das schon Geparkte ganz, auch wenn es über „Höchstens je Aktion“ liegt (vorher wechselte er dann nie); freies Geld im Wallet kommt dabei nur im Rahmen der Limits mit. Eine Einzahlung in den bisherigen Vault startet die Wartezeit für einen besseren nicht mehr neu (vorher wechselte er nie, solange regelmäßig neues Geld kam). **Ab 1.62.0** auch auf Solana: Dollar zu Jupiter Lend, siehe unten |
| **Ernte-Bot** | holt Rewards von [Merkl](https://merkl.xyz) ab (Merkl zahlt sie für viele Pools und Vaults, z. B. Morpho) und tauscht sie in einen Stablecoin oder den Gas-Coin, oder behält sie. Vorher prüft er Merkls Stand am Vertrag (Root und bereits Abgeholtes) und simuliert das Abholen. Er holt ab, wenn zusammen mindestens der eingestellte Betrag offen ist (Standard 5 $); getauscht wird nur, was das Abholen gebracht hat. Scheitert ein Tausch mehrmals, bleibt der Reward im Wallet (ab 1.53.0; vorher scheiterte der Bot daran, bis er sich abschaltete) |
| **Sparplan** | kauft regelmäßig für einen festen Betrag (stündlich bis alle 30 Tage), z. B. täglich 50 USDC in ETH. Der Betrag gilt in dem Token, mit dem gezahlt wird (mit USDC also in Dollar); das Formular nennt den Token, zeigt den Dollarwert und warnt, wenn er über „Höchstens je Aktion“ liegt (dann kauft der Bot je Kauf nur bis zum Limit). Vorgewählt sind der Stablecoin mit dem größten Guthaben zum Zahlen und der Gas-Coin zum Kaufen. Wahlweise nur bis zu einer Kaufgrenze und „Mehr bei Rücksetzern“: 1,5-fach, wenn der Kurs 10 % unter dem Schnitt von 30 Tagen liegt, halb so viel 20 % darüber (nachgerechnet: im Mittel 1 bis 2,5 % günstigerer Durchschnittskurs); reicht das Guthaben bei einem Rücksetzer nur für den normalen Betrag, kauft er ab 1.53.0 den normalen (vorher ließ er den Kauf ganz aus). **Ab 1.52.0:** die Karte nennt die nächste Abbuchung auf die Minute (Wochentag, Datum, Uhrzeit, Betrag in Dollar, Zeit bis dahin) und die drei Termine danach; im Formular „Erster Kauf“ bzw. „Nächster Kauf“ sofort, wie geplant oder zu einem Termin (Datum und Uhrzeit), danach im gewählten Abstand zur selben Uhrzeit. „Erinnerung vor dem Kauf“ (keine, 1, 3, 12 Stunden, 1 oder 3 Tage; neu und für ältere Sparpläne 12 Stunden bei täglichen Käufen) meldet den Kauf vorher mit dem freien Guthaben. Reicht das Guthaben nicht, meldet er das bis zu einen Tag vorher (auch ohne Erinnerung, höchstens alle 12 Stunden), die Karte zeigt „Guthaben reicht nicht“ und wie viel fehlt, die Übersicht einen Hinweis; sonst „Frei im Wallet: …, reicht für n Käufe (der letzte: …)“. Eine Änderung von Betrag, Modus oder Abstand lässt den geplanten Termin stehen (vorher begann der Plan neu und kaufte sofort) |
| **Kurs-Order** | Kauf-Limit (kauft, sobald ein Token höchstens einen Preis kostet), Gewinnmitnahme, Stop-Loss, Trailing-Stop (verkauft, wenn der Kurs um x % unter seinen Höchstkurs seit dem Anlegen fällt) und Preisalarm über/unter (meldet sich nur). Ausgelöst wird erst, wenn die Bedingung zweimal hintereinander gilt (mindestens 10 Sekunden auseinander), mit Kursen, die höchstens 5 Sekunden alt sind. Was die Order bewegt, steht beim Auslösen fest; über dem Limit je Aktion geht sie in mehreren Teilen (Stop-Loss und Trailing-Stop ab 1.53.0 ohne auf das Limit des Tages zu warten) |
| **Positions-Schutz** (ab 1.16.0) | schützt eine Position: Fällt der Kurs eines ihrer Token auf eine Grenze (oder, nachlaufend, um x % unter seinen Höchstkurs seit dem Anlegen), löst er die Position auf wie „Auflösen“ und tauscht auf Wunsch in den anderen Token des Paars. Solange die Bedingung gilt, wartet ein automatischer Rebalance (er würde den fallenden Token nachkaufen). Ohne eigene Limits, er handelt auch über der Gasgrenze. **Ab 1.69.0** auch als **Verlust-Stop**, siehe unten |
| **Pool-Wechsler** (ab 1.56.0) | zieht eine Position von selbst in einen klar besseren Pool desselben Paars auf derselben Chain um (andere Gebührenstufe oder anderer DEX), wenn der andere 24 Stunden lang klar mehr bringt und sich der Umzug nach Kosten deutlich lohnt; ab 1.57.0 auf Wunsch auch auf eine andere Chain (mit Relay); siehe unten |
| **Gas-Wächter** | kauft auf den gewählten Chains Gas-Coin (ETH, BNB, POL, AVAX …, ab 1.61.0 auch SOL) nach, sobald er unter eine Untergrenze fällt (Standard 3 $, aufgefüllt bis 10 $), bezahlt mit dem Stablecoin, von dem am meisten im Wallet liegt |
| **Portfolio-Trader** (ab 1.26.0) | Budget freigeben, den Rest macht er: kauft und verkauft große Coins (Standard BTC, ETH, BNB, AVAX, HYPE, LINK, AAVE, UNI, Gold) auf allen gewählten Chains nach einer gemessenen Trendregel; siehe unten |
| **Funding-Carry** (ab 1.54.0) | hält einen Coin (BTC, ETH, HYPE, SOL) im Spot-Konto von HyperCore und shortet ihn gleich groß auf Hyperliquid: Der Kurs hebt sich auf, übrig bleibt das Funding, das die Longs den Shorts zahlen. Er nimmt den Coin, der in den letzten drei Wochen am meisten zahlte; siehe unten |
| **Lern-Trader** (ab 1.25.0, neu gebaut in 1.70.0) | handelt einen Coin nach dem Marktzyklus: dabei, solange der Trend des Coins und der von Bitcoin nach oben zeigen. Lernt jede Woche dazu, benennt die Ursache jedes Verlusts und steigt Level für Level auf („Road to Glory“). Echtes Geld erst ab Level „Trader“ und nur mit dem Budget, das du ihm zuweist; siehe unten |

#### Verlust-Stop: raus, wenn die Position zu viel verliert (ab 1.69.0)

Knopf „Schutz“ an der Position (EVM und Solana) oder Reiter Bots → „Positions-Schutz“ → Auslöser **„Verlust-Stop“**:

- **Grenze:** 5, 10, 15, 20 % oder eine eigene Zahl. Es zählt das ganze Ergebnis der Position, wie es auf ihrer Karte steht: Kurse, Gebühren,
  Rewards, alle Rebalances, Gas und Tauschkosten. Der bisherige Schutz schaut nur auf den Kurs eines Tokens.
- **Ab wann:** ab Beginn der Position oder „Ab jetzt“. Positionen von vor 1.68.0 können beim Beginn ungenau sein, dann „Ab jetzt“. Das Formular
  zeigt den Stand jetzt und nimmt keine Grenze an, die schon überschritten ist.
- **Beim Auslösen:** Er löst die Position auf und tauscht alles in den Stablecoin des Paars, ohne einen im Paar in USDC (bzw. den Dollar-Token
  der Chain). Ist dieser Dollar-Token selbst unter 0,97 $ gefallen (Stablecoin-Wächter), tauscht er nicht hinein: Beide Token bleiben im Wallet. Danach
  stellt der Bot die Position nicht mehr neu auf. Kosten: Gas und die Tauschgebühr, im Formular vorher geschätzt.
- **Kein Fehlalarm:** Die Grenze muss bei zwei Prüfungen mit mindestens 30 Sekunden Abstand gelten; solange stellt der Bot die Position nicht neu auf (er fragt den Schutz direkt vor jedem Rebalance). Während eines
  Rebalances und ohne aktuellen Wert zählt er nicht. Einen sicheren Schutz gibt es nicht: Fällt der Kurs in Minuten, ist der Verlust größer als die Grenze.

#### Was noch nie mit echtem Geld lief (ab 1.70.2)

Perps, Funding-Carry, der Umzug auf eine andere Chain, der Kauf bei Händlern auf Solana und der HLP-Vault sind an den echten Diensten geprüft, soweit das ohne Geld geht (Unterschriften,
Angebote, Simulationen, Forks). Bis eine davon in deiner App einmal geklappt hat, steht dort, wo das Geld hineingeht, ein gelber Hinweis mit einem Vorschlag für den ersten kleinen Versuch.

#### Erledigte Bots (ab 1.70.2)

Ausgelöste Orders und ein Schutz, der ausgelöst hat, zählen nicht mehr als „an“ („8 von 8 Bots an · 5 erledigt“). Ihre Karten sind kurz, „Was er tat“ klappt die Einzelheiten auf,
„Bearbeiten“ startet sie neu.

#### Stablecoin-Wächter (ab 1.69.0)

Karte im Reiter Bots, von Anfang an eingeschaltet, warnt nur: Er liest alle 5 Minuten den Kurs jedes Dollar-Tokens in deinen Positionen, Vaults
und Wallets (ab 5 $).

- Fällt einer mindestens 1 % unter 1 $ (einstellbar 0,5 bis 3 %), kommt eine Meldung, und auf der Übersicht steht eine rote Karte mit den betroffenen
  Positionen und je einem Knopf „Auflösen in …“. Fällt er weiter, meldet er sich wieder, ebenso wenn er zurück ist.
- **Zwei Quellen:** DexScreener und der tiefste Pool gegen einen anderen Dollar auf der Chain (auf Solana Jupiter). Sagt es nur eine, wartet er zehn
  Minuten und löst nie von selbst auf. Token mit nur einer Quelle nennt die Karte.
- **Auf Wunsch löst er auf** (ab 2, 3, 5 oder 10 %), nur bei zwei Quellen und zweimal hintereinander, und tauscht in den anderen Token der Position.
  Sind beide unter 1 $, fragt er. Was frei im Wallet oder in Vaults liegt, verkauft er nie.
- Solange ein Dollar-Token daneben liegt, rechnet die ganze App mit seinem wirklichen Kurs statt mit 1 $.
- **Grün nur, wenn es stimmt (ab 1.70.1):** „Alle bei 1 $“ steht da nur, wenn jeder Dollar-Token einen aktuellen Kurs hat. Fehlt einer oder ist der letzte älter als 20 Minuten, steht
  „1 von 3 ohne Kurs“ in Gelb, der alte Kurs trägt sein Alter. Ist einer zu tief, aber noch nicht bestätigt, heißt es „auffällig, prüft nach“.

#### Korb-Sparplan: mehrere Token in einem Kauf (ab 1.70.0)

Im Formular des Sparplans oben **„Korb aus mehreren“** wählen:

- **Aussuchen:** „ETF, Aktie, Metall oder Krypto hinzufügen“ öffnet die Suche über alles, was auf der Chain handelt (ETFs und Fonds, Aktien, Edelmetalle,
  Rohstoffe, Krypto-Körbe, Krypto, dazu der Gas-Coin und was in deinem Wallet liegt). Ein Tipp legt einen Token in den Korb, ein zweiter nimmt ihn heraus. 2 bis 12 Token.
  **Solana, ab 1.70.1:** 33 große Coins stehen in der Liste (auch HYPE, ZEC, DOGE, LINK, PENGU, TRUMP), und beim Tippen sucht die App bei Jupiter weiter. Gezeigt wird nur, was
  Jupiter geprüft hat und mindestens 100.000 $ Liquidität hat; Fälschungen mit demselben Namen fallen so heraus. Das gilt auch für den Sparplan auf einen Token und die Kurs-Order.
- **Aufteilung:** „Gleichmäßig“ oder „Eigene Aufteilung“ mit einem Anteil je Token. Zusammen müssen es 100 % sein; „Auf 100 % bringen“ rechnet es passend.
- **Aufteilung halten** (Schalter, aus): Was zurückliegt, bekommt vom nächsten Kauf mehr. So bleiben die Anteile, ohne dass er etwas verkauft. Gemessen (S&P 500, Gold und BTC
  seit 2018) bringt das gleich viel wie feste Anteile, die Schwankung bleibt kleiner.
- **Kosten vorher:** Groß steht da, was ein Kauf des ganzen Korbs kostet, bei jedem Token klein seine eigenen Kosten.
- **Kaufen:** Jeder Token ist ein eigener Tausch. „Vorher fragen“ macht einen Vorschlag für den ganzen Korb. Geht ein Token gerade nicht (kein Weg, kein Kurs, Börse zu), kauft er die
  anderen, versucht diesen noch zweimal und lässt ihn dann aus; das Geld dafür bleibt im Wallet. Haben Händler nur zu, wartet er bis zur Öffnung, längstens bis zum
  nächsten Termin. Endet die App mitten im Kauf, geht es mit den offenen Teilen weiter, nichts wird doppelt gekauft.
  Bremst ein Dienst (Jupiter erlaubt etwa 60 Anfragen je Minute), macht der Bot Pausen; das zählt nicht als Fehlversuch (ab 1.70.1).
- **Börsenzeit (ab 1.70.1):** Fällt der erste Kauf in eine Zeit, in der die Börse in New York zu ist, sagt das Formular, welche Token des Korbs das betrifft. Die Feiertage und kurzen Tage der
  Börse kennt die App (auch beim Sparplan auf einen Token und beim Warten auf Händler).
- **Karte:** Balken und Liste mit Wert und Anteil jedes Tokens (jetzt und gewünscht), eingezahlt und jetzt wert. Es zählt nur, was dieser Sparplan gekauft hat.
- Alle Token eines Korbs liegen auf **einer Chain**. Die größte Auswahl hat Solana. Wechselst du die Chain, bleiben die Token, die es dort auch gibt.
- Kaufgrenze und „Mehr bei Rücksetzern“ gibt es nur für einen einzelnen Token.

#### Sparplan auf ETFs und Aktien (ab 1.67.0)

Bis 1.66.3 bot der Sparplan nur Token an, die schon in der Wallet lagen oder zu den großen Coins gehören. Jetzt kauft er alles, was auf der
Chain handelt:

- **Aussuchen:** unter „Finden“ → „ETF & Aktien“ mit dem Knopf „Sparplan“, oder im Formular mit „ETF, Aktie, Metall oder Korb suchen“
  (Name, Kürzel oder Thema, z. B. „S&P 500“, „NVDA“, „Halbleiter“; dazu Knöpfe für ETFs und Fonds, Krypto-Körbe, Aktien, Edelmetalle, Rohstoffe und
  Krypto). Dieselbe Suche hat die **Kurs-Order** für Kauf-Limit und Preisalarm. Wechselst du die Chain, bleibt derselbe ETF gewählt, wenn er dort handelt.
- **Was ein Kauf kostet, steht groß im Formular, bevor es den Sparplan gibt:** der Anteil in Prozent und Dollar aus Gebühr, Kurs des Tauschs
  und Gas, wie viel du bekommst und über welchen Weg. Grün bis 1 %, gelb darüber, rot, wenn der Bot so nicht kaufen würde (mit Grund). Liegt
  der Betrag über „Höchstens je Aktion“, rechnet der Kasten mit dem, was der Bot dann wirklich kauft.
  Gebühren eines Hooks oder des Tokens selbst stehen in einem eigenen Kasten.
- **Hinweise zum Token:** Hebel, Warnung bei kleinen Anbietern, wenig Liquidität, und ob der Kauf in eine Zeit fällt, in der die Börse in New York zu ist
  (Feiertage kennt die App nicht).
- **Kein Kauf ins Blaue:** Automatisch kauft der Sparplan nur, wenn er den Kurs beider Token kennt und dieser zum Pool passt. Sonst wartet er und versucht
  es alle zehn Minuten wieder; mit „Vorher fragen“ entscheidest du. Auf Solana kauft er keinen Token, der mehr als 3 % jeder Bewegung behält.
- Ein Token ist eine Forderung gegen seinen Emittenten, kein Fondsanteil wie beim Broker. **Für einen Welt-ETF geht der Sparplan nicht:** Vanguard
  Total World (VTx) hat keinen Pool; ab 1.69.0 kauft ihn der Sparplan auf Solana bei Händlern. Der MSCI World von Ondo (URTHon) ist nicht ausgegeben. Günstiger ist ein
  Token auf den S&P 500 (SPYx auf Solana: 0,01 % Verlust bei 100 $, IVVc auf Base).

**Tauschen findet mehr Wege (ab 1.67.0), auch im Reiter „Swap“:** Uniswap-V4-Pools mit ungewöhnlicher Gebühr oder mit Hook zählen jetzt mit (Nebius auf der
Robinhood Chain: 100 $ verloren vorher 86 %, jetzt 1,1 %; QQQx auf Ink vorher 95 %, jetzt 0,4 %), und zwischen zwei Pools geht die App auch über
die Token, gegen die ein ETF wirklich handelt (auf X Layer xBTC, xETH und wSPYx: Circle vorher 34 %, jetzt 0,1 %). Behält ein Hook etwas, steht das in der
Bestätigung. Auf X Layer stimmt damit auch der Dollarwert solcher Aktien-Token; bei Circle stand er rund 43 % zu hoch.

#### Sparplan, Kurs-Order, Gas-Wächter und Zins-Optimierer auf Solana (ab 1.61.0)

Mit einer Solana-Wallet in der App (Übersicht → Solana) steht im Formular von Sparplan und Kurs-Order auch die Chain
**Solana**. So kaufst du z. B. jede Woche SOL, gestaktes SOL (JitoSOL, JupSOL …), cbBTC oder einen xStock wie SPYx, oder
setzt einen Stop-Loss auf dein SOL.

- **Token:** alles, was in der Solana-Wallet liegt, dazu die Dollar-Token, gestaktes SOL, große Coins (cbBTC, WBTC, ETH,
  JUP, RAY, ORCA, JTO, PYTH, RENDER) und die ETF- und Gold-Token mit Pools auf Solana. Bei xStocks gelten die Mengen, die
  Wallets anzeigen.
- **Tausch:** wie im Reiter Swap über das beste Angebot von Jupiter, Raydium und Relay; die Transaktion wird vor dem
  Signieren geprüft und simuliert. Kurse kommen von Jupiter. Alle anderen Regeln (Testmodus, Vorher fragen, Limits,
  Erinnerung, Verlustschutz) sind dieselben wie auf den anderen Chains.
- **Was er nie anfasst:** 0,03 SOL für Gebühren und Miete, das Geld laufender Vorgänge deiner Solana-Positionen und deren
  Rest für die nächste Einzahlung. Ist der Bot einer Position gerade am Zug, warten Sparplan und Kurs-Order.
- **Gas-Wächter:** Unter „Chains“ gibt es auch „Solana“: Fällt dein SOL unter die Untergrenze, kauft er es mit dem
  Dollar-Token nach, von dem am meisten in der Solana-Wallet liegt. Der Tausch selbst braucht etwa 0,0023 SOL; ist nicht
  einmal das da, meldet er sich.
- **Zins-Optimierer (ab 1.62.0):** Mit der Chain „Solana“ verleiht er freie USDC, USDT oder USDG ab 20 $ bei Jupiter Lend,
  innerhalb seiner Limits; „Bleibt im Wallet“ hält einen Betrag zurück. Zu wechseln gibt es nichts, je Token gibt es
  dort nur diesen einen Ort. Zahlt Jupiter Lend weniger als 0,5 % im Jahr, zahlt er nichts Neues ein. Die Karte zeigt
  Eingezahlt, Wert jetzt, Zins und Zinsen bisher, nur für seine eigenen Anteile. Zurück holst du das Geld an der
  Solana-Karte mit „Zurück“; liegt der Betrag danach wieder frei im Wallet, parkt er ihn beim nächsten Blick erneut,
  solange er an ist.
- **Keine doppelte Aktion:** Der Bot speichert die Signatur, bevor die Transaktion rausgeht. Endet die App mittendrin,
  fragt er beim nächsten Start genau diese Transaktion ab: durchgegangen heißt gebucht, abgelaufen oder gescheitert
  heißt neuer Versuch.

#### Pool-Wechsler: der bessere Pool desselben Paars (ab 1.56.0)

Dasselbe Paar liegt oft in mehreren Pools: WETH/USDC etwa in Uniswap V3 mit 0,05 % und 0,3 % Gebühr, in Aero CL50 und
CL100. Welcher mehr bringt, ändert sich mit der Zeit. Der Pool-Wechsler beobachtet eine Position und zieht sie um,
sobald sich das klar lohnt:

- **Vergleich:** Alle 30 Minuten vergleicht er den Pool der Position mit den Pools desselben Paars auf derselben Chain
  im Pool-Finder, die die App verwalten kann (ab 250 Tsd. $ TVL). Ein anderer gilt als besser, wenn er im Schnitt von
  30 Tagen mindestens ein Viertel und die eingestellten Prozentpunkte (Standard 5) mehr APR bringt.
- **Erst nach einem Tag:** Bleibt derselbe Pool 24 Stunden am Stück besser, rechnet er: Was bringt ein Monat dort mehr
  (bei gleichem Wert der Position), und was kostet der Umzug (Gas für Auflösen und Anlegen, dazu der Tausch ins
  Verhältnis des neuen Pools, höchstens die Hälfte des Werts)? Erst wenn der Mehrertrag eines Monats die Kosten
  dreimal deckt, zieht er um. Für kleine Positionen oder auf Ethereum (teures Gas) lohnt sich das selten; dann wartet er.
- **Umzug:** Er löst die Position auf (aus Gauge oder Farm, Liquidität ab, Gebühren und Rewards abgeholt; beide Token
  bleiben im Wallet) und legt genau diese Token im besseren Pool neu an: gleiche Breite der Range, gestakt wie
  vorher, dieselben Einstellungen (Modus, Range, Compound, Wartezeit, Slippage). War die Range „wie beim Start“, bekommt
  die neue Position die Breite der alten als feste Range. Ein Positions-Schutz und der Wechsler selbst folgen der neuen
  Position.
- **Sicher:** Er nimmt nur, was das Auflösen ausgezahlt hat, nie anderes Geld des Wallets; bis zum Anlegen fassen die
  anderen Bots diese Token nicht an. In der Mindest-Stakezeit eines Aero-Gauges wartet er (sonst verfielen die AERO).
  Scheitert das Anlegen, versucht er es wieder (die Token liegen solange im Wallet, du bekommst eine Meldung); fehlen
  die Token danach (ein früherer Versuch hat die Position doch angelegt, die Antwort ging verloren), legt er keine
  zweite an, sondern sagt es (die Suche „Positionen der Wallet suchen“ findet sie).
- **Wo:** im Reiter Bots als Vorlage, oder am Hinweis „Besserer Pool“ einer Position mit „Von selbst umziehen“.
  Testmodus meldet nur, wann und wohin er umgezogen wäre; „Vorher fragen“ schlägt den Umzug vor.
- **Auf Solana (ab 1.62.0)** gelten dieselben Regeln für die Pools eines Paars auf Orca, Raydium und Meteora. Vor dem
  Auflösen prüft er, ob der neue Pool die Position nimmt (offen für neue Positionen, dieselben Token), und was der Umzug kostet, samt der Miete für
  Tick- oder Bin-Arrays, die es dort noch nicht gibt. Meteora-Pools, die für die Range zu eng sind, kommen nicht in Frage
  (eine Position fasst 69 Bins: beim Bin-Schritt 4 reicht das bis ±1,4 %, bei 10 bis ±3,5 %); er nimmt dann den
  nächstbesten Pool. Dasselbe gilt für den Hinweis „Besserer Pool“ an der Karte. Die Position behält ihren Eintrag in der App mit allen
  Einstellungen, Schutz und Verlauf; Rewards in anderen Token tauscht er in das Paar. Nimmt der neue Pool sie dreimal
  nicht, geht sie zurück in den alten. Löst der Positions-Schutz mitten im Umzug aus, wird nichts mehr angelegt, sondern
  alles ausgezahlt. Hat ein Paar mehrere Orca-Pools, nennt DefiLlama deren Gebühr nicht: Dann weiß er nicht, welcher
  der eigene ist, und vergleicht nicht.
- **Auch auf anderen Chains (ab 1.57.0, Schalter im Formular, aus bis du ihn einschaltest):** Dasselbe Paar zahlt auf
  einer anderen Chain oft viel mehr, meist Aero auf Base mit seinen AERO. Gemessen an der Geschichte von DefiLlama
  (Aug. 2025 bis Okt. 2026): Wo Aero auf Base für ETH/USDC, BTC/ETH und BTC/USDC klar mehr zahlte als Uniswap auf
  Arbitrum oder Ethereum, hielt der Vorsprung meist über Monate (an 73–100 % der Tage, Strecken von 60 bis 216 Tagen);
  gegen OP wechselte es öfter. Deshalb verlangt er für eine andere Chain mehr: anderthalbmal und mindestens 10 Punkte
  mehr als der beste Pool, den die Position auf ihrer eigenen Chain haben könnte, und mindestens 1 Mio. $ TVL. Die
  Bridge ist billig (echte Angebote von Relay am 21.12.2026: USDC 0,01 %, ETH 0,08 %, WBTC → cbBTC 0,29 %); ihre
  Gebühren zählen zu den Kosten. **Vor dem Auflösen** prüft er den Weg: Jeder Token der Position findet seinen Gegenpart
  im neuen Pool (WETH → WETH, WBTC → cbBTC, USDC.e → USDC), die Wallet hat dort Gas für die neue Position, und Relay
  nennt für beide Token einen Weg mit seinen Gebühren. Dann löst er auf und schickt jeden Token einzeln mit Relay
  hinüber (nur, was das Auflösen ausgezahlt hat); erst wenn beide angekommen sind, legt er die neue Position an.
  Endet die App mitten im Senden, sieht er am Guthaben, ob es rausging, und schickt nichts doppelt. Gibt Relay einen
  Token zurück oder nimmt ihn nach fünf Versuchen nicht, bleibt er auf der alten Chain im Wallet (du bekommst eine
  Meldung); kommt gar nichts hinüber, legt er die Position wieder im alten Pool an. WETH gibt Relay als ETH zurück: Der
  Bot wartet, bis es da ist, und wandelt es wieder in WETH um (ab 1.65.0).

Die APR des Pool-Finders ist der Durchschnitt aller Positionen eines Pools, nicht die deiner Range: Ein Umzug bringt im
Schnitt mehr, nicht in jeder Woche.

#### Funding-Carry: Funding auf Hyperliquid (ab 1.54.0)

Wer auf Hyperliquid mit Perps long ist, zahlt den Shorts jede Stunde Funding. Schon der Grundzins sind 0,01 % je
8 Stunden (11 % im Jahr), in Anstiegen oft viel mehr. Der Bot verdient daran, ohne auf den Kurs zu setzen:

- **Zwei Seiten, gleich groß:** Er kauft den Coin im Spot-Konto von HyperCore (BTC, ETH und SOL als UBTC, UETH und
  USOL, die Token von Unit; HYPE direkt) und shortet den Perp in derselben Menge. Steigt der Kurs, verliert der
  Short, was der Coin gewinnt, und umgekehrt. Mit Hebel 2× liegen zwei Drittel des Budgets im Coin und ein Drittel als
  Marge des Shorts im Perps-Konto (mit 1× je die Hälfte).
- **Wahl des Coins:** Einmal am Tag liest er das Funding der letzten drei Wochen (stündlich, von Hyperliquid) und nimmt
  den Coin, der am meisten zahlte. Er wechselt nur, wenn ein anderer aufs Kapital mindestens 4 Punkte im Jahr mehr
  bringt (ein Wechsel kostet etwa 0,3 % des Kapitals). Zahlte sein Coin zuletzt kein positives Funding und keiner
  besser, schließt er und wartet mit USDC. Coins mit einer Perps-Position von dir oder einem anderen Bot lässt er aus
  (Hyperliquid führt je Coin nur eine Position).
- **Schutz:** Nach 25 % Kursbewegung (mit 1× 40 %) gleicht er aus: Bei einem Anstieg verkauft er so viel vom Coin, wie
  der Short verloren hat, und bringt das USDC als Marge ins Perps-Konto, bei einem Fall kauft er vom Gewinn des Shorts
  nach. Der Short hat an der Börse einen Stop 35 % über dem Kurs des letzten Ausgleichs (mit 1× 60 %), immer vor der
  Liquidation. Löst er aus, verkauft der Bot beim nächsten Blick auch den Coin. Fehlt nach dem Short die Spot-Seite
  (kein Gegenüber im Buch), schließt er den Short sofort wieder. Deine eigenen UBTC, UETH, USOL oder HYPE auf HyperCore
  fasst er nicht an: Er führt Buch über seine Menge.
- **Geld:** Das USDC muss auf HyperCore liegen (Spot- oder Perps-Konto; Reiter Swap → Bridge, Karte HyperCore). Ab
  50 $. Er verschiebt es selbst zwischen Spot und Perps (vom Wallet signiert wie die HyperCore-Karte).
- **Karte:** Wert, Funding bisher, Gebühren, die beiden Seiten mit Stop, warum er den Coin hält, und eine Tabelle mit
  dem Funding jedes Coins der letzten drei Wochen und was es aufs Kapital bringt.

**Gemessen** (Funding stündlich und Tageskerzen von Hyperliquid, Juni 2023 bis Dezember 2026, HYPE ab Dezember 2024;
Gebühren 0,07 % Spot und 0,045 % Perp plus 0,04 % Slippage je Seite):

| Variante (Hebel 2×) | im Jahr aufs Kapital | größter Rückgang |
|---|---|---|
| immer BTC | 9,8 % | unter 1,5 % |
| immer ETH | 9,6 % | unter 1,5 % |
| immer HYPE | 12,2 % | unter 1,5 % |
| Wahl nach 3 Wochen (BTC, ETH, HYPE, SOL) | 13,4 % | unter 1 % |

Je Jahr mit der Wahl: 2023 (ab Juni) 15,0 %, 2024 19,5 %, 2025 14,6 %, 2026 5,6 % (das Funding war 2026 meist nur der
Grundzins oder darunter). Hebel 3× brachte nicht mehr und wurde einmal liquidiert (HYPE, 2025), deshalb höchstens 2×.
Feste Ein- und Ausstiegsschwellen halfen in keiner Messung. **Ehrlich gesagt:** Das ist kein risikoloser Zins. Das
Funding kann wochenlang null oder negativ sein, ein sehr schneller Anstieg kann den Stop vor dem Ausgleich auslösen,
und es bleiben die Risiken von Hyperliquid selbst und der Token von Unit (UBTC, UETH, USOL sind gebrückt). Im Testmodus
rechnet er auf dem Papier mit dem echten Funding. Nicht am Gerät und nicht mit echtem Geld geprüft, nur gegen eine
nachgespielte Börse.

#### Portfolio-Trader: alle Chains (ab 1.26.0)

Du weist ihm ein Budget zu, er verteilt es selbst auf die gewählten Coins und Chains:

- **Regel** (`src/trading/portfolio.ts`): Jeder Coin bekommt einen Anteil des Budgets und hält davon so viel, wie
  sein Tagesschluss über seinen Durchschnitten von 40, 80 und 160 Tagen liegt (über allen dreien: der ganze Anteil,
  über zweien: zwei Drittel, unter allen: nichts, das Geld bleibt in Stablecoins). „Ruhig“ nimmt weniger von Coins,
  die stark schwanken. Kleine Abweichungen (unter einem Viertel des gleichen Anteils) lässt er, das spart Gebühren.
- **Risiko jederzeit wechseln (ab 1.66.0):** „Ruhig“ und „Normal“ stehen nebeneinander auf seiner Karte, jedes mit
  Ergebnis und größtem Rückgang im Rückblick deiner Coins. Antippen fragt nach und nennt dabei, wie viel er heute mit
  jedem in Coins halten will, wie tief beide mit dem Absturz von 2022 fielen und ob dein Not-Stopp davor zuschlägt. Der
  Wechsel geht immer, auch wenn er Coins hält, pausiert oder sein Not-Stopp ausgelöst hat (der bleibt dann an). Er
  passt sich beim nächsten Durchlauf an, was er hält; das kostet Tauschgebühren. Mit Hebel über 1× geht nur „Ruhig“:
  Der Wechsel auf „Normal“ stellt ihn auf 1×.
- **Neu gemessen (22.12.2026,** Regel 3, 9 Coins, echte Tageskurse seit Juli 2021, 0,3 % je Tausch**):** „Ruhig“
  +107 % bei höchstens 29 % Rückgang, „Normal“ +142 % bei 42 %, nur Halten +58 % bei 79 %; mit 4 % Zinsen auf das freie
  Geld +141 % und +177 %. In Jahren „Ruhig“ 19, −21, 32, 37, 13 und 7 %, „Normal“ 28, −30, 45, 51, 12 und 11 %. Seit
  2025 +20 % (13 %) und +22 % (17 %), Halten −41 %. Ein Not-Stopp bei 35 % hätte „Normal“ im November 2022 angehalten,
  „Ruhig“ nie.
- **Regel 3 (ab 1.52.0):** Durchschnitte von 40, 80 und 160 statt 50, 100 und 200 Tagen, und ein Coin wechselt die
  Seite eines Durchschnitts erst, wenn er 2 % darüber bzw. darunter schließt (vorher bei jedem Wackeln um den
  Durchschnitt: kaufen, verkaufen, kaufen). Gemessen am 20.12.2026 mit 0,3 % Kosten je Tausch: in allen 18
  Rückblicken besser (9, 8 und 16 Coins, ab Juni 2021, 2023 und 2025, „Ruhig“ und „Normal“), z. B. 9 Coins ab
  Juni 2021 „Ruhig“ +93 % statt +77 % (größter Rückgang 29 % statt 28 %), „Normal“ +117 % statt +74 %, ab 2025
  +21 % statt +12 %; in jedem Kalenderjahr 2021 bis 2026 und bei 233 von 288 zufälligen Mischungen aus 8 Coins
  besser, auch mit 0,1 und 0,5 % Kosten, mit etwa 40 % weniger Tauschen. Die Schwelle allein (1 bis 3 %) und die
  schnelleren Durchschnitte allein halfen auch; 5 % Schwelle oder nur 100/200 Tage kosteten. Mit Zinsen auf das
  freie Geld (4 % im Jahr angenommen) ab Juni 2021 „Ruhig“ +126 %. Bestehende Portfolio-Trader rechnen ihren
  Rückblick beim ersten Blick nach dem Update neu (Notiz „Neue Regel …“), was sie halten, folgt den neuen Zielen.
- **Anteile nach Schwankung (ab 1.29.0):** Ruhige Coins bekommen mehr vom Kapital, stark schwankende weniger
  (im Verhältnis 1 / Schwankung der letzten 60 Tage), keiner mehr als das Doppelte des gleichen Anteils; ohne diesen
  Deckel bekäme Gold gut ein Drittel. Beispiel Dezember 2026 mit 9 Coins: Gold 22 %, BTC 11 %, UNI 7 % (gleich
  verteilt wären es je 11 %). Bis 1.28.1 bekam jeder Coin den gleichen Anteil.
- **Gemessen** an echten Tageskursen von Hyperliquid mit 0,3 % Kosten je Tausch (Stand 18.12.2026, 9 Coins BTC, ETH,
  BNB, AVAX, HYPE, LINK, AAVE, UNI, Gold): seit Juni 2021 Regel „Ruhig“ +76,5 % (größter Rückgang 28 %), „Normal“
  +74,4 % (43 %), nur Halten +16 % (79 %); seit 2023 Regel +106 % bzw. +124 %, Halten +195 %; seit 2025 Regel +12 %
  bzw. +12 %, Halten −40 %. Gegenüber gleichen Anteilen (seit 2021 „Ruhig“ +73,9 % bei 31 % Rückgang) brachten die
  Anteile nach Schwankung in 17 von 18 Fällen mehr (8, 9 und 16 Coins, drei Zeiträume, beide Risiken), mit 16 Coins
  seit 2021 +63 % statt +55 %. Der Lern-Trader kam in derselben Messung je Coin im Mittel auf −15 %. Die Regel
  verpasst den Anfang von Anstiegen und schützt vor tiefen Abstürzen.
- **Coins zur Wahl (ab 1.30.0: 37):** die 9 vorgewählten, dazu AERO, ARB, OP, CAKE, POL, MNT, die großen Coins anderer
  Chains als Token auf den Chains der App (XRP, SOL, DOGE, ADA, LTC, TRX, DOT, NEAR als Binance-Peg-Token auf der BNB
  Chain, XRP auch als cbXRP auf Base) und DeFi-Token (ENA, LDO, PENDLE, CRV, ONDO, ENS, FET, INJ, ETHFI, MORPHO, SKY,
  VIRTUAL, GMX, WLFI auf Ethereum, Arbitrum bzw. Base). Jede Adresse ist an der Chain und bei CoinGecko geprüft, jeder
  Token hat mindestens 0,4 Mio. $ Liquidität und Tageskerzen bei Hyperliquid. Mehr Coins machten die Regel im Rückblick
  nicht besser: mit XRP dazu seit 2021 „Ruhig“ +67 % statt +76,5 % (seit 2023 +96 % statt +106 %, in allen sechs
  Messungen schlechter), mit 16 Coins (dazu SOL, XRP, DOGE, ADA, LTC, ARB, OP) +63 % statt +76,5 %. Das Formular sagt,
  wenn ein gewählter Coin auf keiner gewählten Chain zu haben ist.
- **Analyse je Coin (ab 1.29.0,** `src/trading/analysis.ts`**):** Auf der Karte unter jedem Coin aufklappbar:
  Fibonacci-Stufen (23,6 bis 78,6 %) des Anstiegs bzw. Falls der letzten 200 Tage und wie weit der Kurs davon
  abgegeben bzw. aufgeholt hat, die nächste Unterstützung und der nächste Widerstand (Fibonacci-Stufen, Hoch und Tief,
  50/100/200-Tage-Schnitt), RSI (14), MACD (12, 26, 9), ADX (14) und Bollinger (20, 2), jeweils in Klartext.
- **Zusatz-Werkzeuge im Rückblick:** Der Rückblick rechnet für die Coins des Bots aus, was jedes Werkzeug zusätzlich
  zur Regel gebracht hätte (Fibonacci als vierte Stimme, RSI über 50, MACD über der Signallinie, halber Anteil bei ADX
  unter 20, halber Anteil bei RSI über 80). **Sie entscheiden nicht mit:** In der Messung hielt keins über Coin-Gruppen,
  Zeiträume und beide Risiken. Fibonacci brachte mit 9 Coins seit 2021 +80 % statt +77 %, mit 16 Coins +51 % statt
  +63 % und mit „Normal“ bis zu 22 Punkte weniger; RSI über 50 half nur mit „Ruhig“; Verkaufen bei „überkauft“
  kostete überall 15 bis 20 Punkte.
- **Zinsen auf freies Geld (ab 1.30.0; ab 1.30.1 nur mit deiner Zustimmung):** Was nicht in Coins steckt, parkt er
  in einem großen Stablecoin-Vault des Vault-Finders (in der App einzahlbar, ab 5 Mio. $ TVL, mindestens 14 Tage
  Daten, ohne Sperrfrist, bester Zins ohne Reward-Token) auf einer seiner Chains, wo das Wallet den Stablecoin hat; er
  parkt erst, wenn nichts zu kaufen ist und ein Monat Zinsen das Gas dreimal deckt. Vor einem Kauf holt er das Nötige
  heraus, die Zinsen zählen als Gewinn. Gemessen seit Juni 2021 mit 4 % Zinsen: „Ruhig“ +102 % statt +73 % bei 25 statt
  28 % größtem Rückgang.
  - **Zustimmung:** Ab 1.30.1 ist „Freies Geld verzinsen“ für neue Bots aus. Einschalten im Formular oder auf der
    Karte mit „Zinsen erlauben …“: Der Dialog nennt den Vault, den er jetzt nehmen würde (Name, Protokoll, Chain, TVL,
    APR), wie viel frei ist und was das im Monat brächte, und das Risiko (ein Vault ist ein Vertrag). Mit echtem Geld
    bestätigst du mit Fingerabdruck/PIN. „Zinsen ausschalten“ holt beim nächsten Durchlauf alles aus dem Vault zurück.
  - **Nur eigenes Geld:** Er zahlt nur aus seinem Budget ein und merkt sich seine eigenen Anteile am Vault. Er zählt
    und holt nur diese: Liegen der Zins-Optimierer oder deine eigene Einzahlung im selben Vault, bleiben sie unberührt
    (vor 1.30.1 rechneten beide Bots alle Anteile des Wallets zu ihren). Bücher aus 1.30.0 rechnen ihre Anteile einmal
    aus dem eingezahlten Betrag.
  - **Gesperrt für andere Bots:** Sein freies Geld (Budget außerhalb von Coins und Vault) ist für alle anderen Bots
    gesperrt: Sparplan, Kurs-Order, Gas-Wächter, Lern-Trader und Zins-Optimierer sehen es nicht als verfügbar (vor
    1.30.1 nur der Zins-Optimierer). Es liegt in den Stablecoins seiner Chains, die größten zuerst.
  - **Anzeige:** Die Karte zeigt, wie viel wo liegt: Vault, Protokoll, Chain und TVL, **Eingezahlt**, **Wert jetzt**,
    **APR** und **Zinsen bisher**, dazu was das bei der APR von jetzt am Tag und im Monat bringt; daneben, was noch
    ohne Zinsen im Wallet liegt. Ohne Zustimmung nennt sie den Vault und die APR, die möglich wären. Im Testmodus
    rechnet er die Zinsen des besten Vaults auf dem Papier.
- **Geld aus (ab 1.32.0):** Im Formular wählst du vorher, aus welchem Stablecoin sein Budget kommt, etwa „USDC auf
  Base“ (vorgewählt ist der Stablecoin mit den meisten Dollar auf den gewählten Chains; „Automatisch“ verteilt wie bis
  1.30.1 auf die Stablecoins seiner Chains, die größten zuerst). Sein freies Geld legt er dort für sich zurück, kauft
  nur damit und bringt nur das über Relay auf die Chain eines Coins; was er hingebracht oder für verkaufte Coins
  bekommen hat, bleibt dort seins (`PortfolioBook.spots`). Andere Stablecoins des Wallets fasst er nicht an.
- **Was im Wallet für ihn liegt (ab 1.32.0):** Die Karte zeigt im Block „Im Wallet für den Bot“, welcher Stablecoin
  auf welcher Chain für ihn zurückgelegt ist (für die anderen Bots gesperrt, für dich nicht), was im Vault und was in
  Coins steckt, und warnt, wenn im Wallet ein Teil seines Budgets fehlt. In der Wallet-Liste auf der Übersicht steht
  unter jedem Token, wie viel davon die Bots für sich halten („20,00 für Portfolio-Trader“).
- **Zu kleines Budget (ab 1.32.0):** Käufe unter 10 $ lässt er aus (Gas und Gebühren). Formular und Karte sagen, wenn
  das Budget für die Coins zu klein ist: Mit 20 $ auf 15 Coins ist ein Anteil etwa 1,33 $, höchstens 2,67 $, so kauft
  er nie. Ab 10 $ je Coin kauft er ganze Anteile, ab 30 $ je Coin folgt er der Regel in Dritteln wie im Rückblick.
  Parken im Vault geht ab 1.32.0 schon ab 10 $ freiem Geld (vorher 50 $), wenn ein Monat Zinsen das Gas dreimal
  deckt; warum er gerade nicht parkt, steht auf der Karte.
- **Marktwissen (ab 1.30.0):** Die Karte zeigt die **Bitcoin-Marktlage** (Bitcoin über oder unter seinem
  200-Tage-Schnitt, seit wann) und je Coin das **Funding** seiner Perps auf Hyperliquid (im Jahr, mit Einordnung und
  offenen Kontrakten). Beides entscheidet nicht mit: Ein halber Anteil für Altcoins, solange Bitcoin unter seinem
  Schnitt liegt (Werkzeug „Bitcoin-Marktlage“ im Rückblick), senkte seit 2021 in allen sechs Messungen den größten
  Rückgang (z. B. 28 → 25 %), kostete aber im Anstieg 2023/24 10 bis 15 Punkte; Coins bei hohem Funding (über 30 % im
  Jahr) zu halbieren kostete seit 2023 6 bis 40 Punkte, mehr kaufen bei negativem Funding änderte fast nichts.
- **Ablauf:** Nach jedem Tagesschluss (UTC) liest er die Tageskerzen und rechnet die Regel; beim Anlegen rechnet er sie
  über die letzten Jahre durch (Rückblick auf der Karte). Er kauft jeden Coin auf der Chain, wo Stablecoins und Gas
  im Wallet liegen (ETH auf Base, Arbitrum, OP …, BNB auf BSC, HYPE auf HyperEVM usw.); fehlen dort Stablecoins,
  bringt er welche über Relay von einer anderen Chain hin. Je Durchlauf eine Änderung mit echtem Geld.
- **Schutz:** Limits wie bei allen Bots, Not-Stopp (Standard: 35 % unter dem Höchststand verkauft er alles und nimmt
  kein echtes Geld mehr, bis du es erlaubst), was er gekauft hat, fassen andere Bots nicht an. Im Testmodus kauft er
  nur auf dem Papier.
- **Überarbeitet in 1.53.0:**
  - Der Not-Stopp verkauft auch dann, wenn die 24 Aktionen des Tages schon verbraucht sind (seit 1.51.0 für alles,
    was schützt).
  - Kann er einen Coin gerade nicht kaufen oder verkaufen (kein Weg zum Tauschen, eine Chain antwortet nicht, Gas zu
    teuer für den Betrag), steht der Grund an der Zeile des Coins. Die anderen Coins handelt er trotzdem. Vorher hielt
    ein einziger Coin den ganzen Bot an, und die Karte meldete dann manchmal fälschlich „fehlt Gas“.
  - Liegt sein freies Geld im Vault, holt er das Geld für alle Käufe des Tages in einer Transaktion heraus (vorher
    eine je Coin).
  - Er prüft, ob seine Coins noch im Wallet liegen. Hast du welche von Hand verkauft oder weggeschickt, zählt er sie
    nach einer Minute nicht mehr. Sie gelten als Entnahme, nicht als Verlust: Das Kapital sinkt, aber der Not-Stopp
    löst nicht aus, und das Ergebnis zählt sie mit. Vorher hielt er ihren Wert für freies Geld.
  - Einen Coin, den er noch nicht hält, kauft er wie im Rückblick ab 10 $, auch wenn sein Ziel unter einem Viertel
    des gleichen Anteils liegt. Vorher ließ er solche Käufe aus, der Rückblick nicht.
  - Den Rückblick rechnet er jeden Monat neu.
  - Im Testmodus rechnet er mit dem Kurs von jetzt, ohne Kurs mit dem Tagesschluss. So greift der Not-Stopp auch auf
    dem Papier zwischen zwei Tagesschlüssen.
  - Coins ohne Tageskerzen bei Hyperliquid und zu junge Coins (unter 101 Tagen) nennt die Karte mit Grund. Am
    19.12.2026 hatten alle 37 Coins der Liste Tageskerzen.
  - Hyperliquid drosselt große Abfragen: 37 Coins mit Kerzen über 1.300 Tage auf einmal endeten in HTTP 429. Für den
    Rückblick fragt er deshalb alle 2,5 s und versucht es nach einer Drosselung noch einmal. Der Rückblick wartet, bis
    alle Coins da sind.
  - Formular und Karte sagen, wenn der Kauf mit den Grenzen länger als einen Tag dauert, zum Beispiel 20.000 $ bei
    höchstens 5.000 $ am Tag.
- **Mit Hebel auf Hyperliquid (ab 1.50.0):** Unter „Handelt auf“ wählst du „Hyperliquid Perps (Hebel, Short)“. Dann
  hält er dieselben Coins nach derselben Regel als Perps auf Hyperliquid, mit dem USDC im **Perps-Konto** (erst über
  „USDC zwischen Spot und Perps“ im Reiter Swap → Bridge einzahlen), Marge über das ganze Konto (Cross):
  - **Hebel** 1×, 1,5×, 2× oder 3×: die Positionen zusammen höchstens so viel mal das Kapital. Über 1× nur mit dem
    Risiko „Ruhig“ (mit „Normal“ und Hebel fiel das Kapital im Rückblick um 60 bis 97 %, siehe unten). Wählst du im
    Formular „Normal“, stellt es den Hebel auf 1× und sagt es (ab 1.66.0).
  - **Short im Abwärtstrend** (Schalter): 3/3 Durchschnitte darunter voll long, 2/3 ein Drittel long, 1/3 ein Drittel
    short, 0/3 voll short. Gemessen besser als ein Short nur unter allen Durchschnitten.
  - **Stop an der Börse** für jede Position, so groß wie sie, auf 80 % des Wegs zur Liquidation durch den Hebel
    (3× 27 %, 2× 40 %, sonst 50 % vom Kurs). Er wirkt auch, wenn die App schläft; zieht der Kurs mit, setzt der Bot ihn
    nach. Löst er aus, bucht der Bot den Verlust und öffnet den Coin erst nach der nächsten Tageskerze wieder. Ab
    1.52.0 bucht er dabei den echten Ausführungspreis und Gewinn/Verlust nach Gebühren aus Hyperliquids Ausführungen
    (`userFillsByTime`, erst die des Stops, sonst alle nach seinem letzten Blick); nur ohne Antwort wie vorher zum
    Stop- bzw. Kurs. Ebenso, wenn eine Position von Hand verkleinert wurde.
  - Orders gehen sofort oder gar nicht (IOC), höchstens 1 % vom Kurs; neue Positionen innerhalb der Limits, Schließen
    und Verkleinern immer. Funding (stündlich) und Gebühren (0,045 % je Order) zählt er im Kapital mit; die Karte
    zeigt Positionen, Einstieg, Gewinn, Stop, Liquidationspreis, Funding und das Perps-Konto.
  - Positionen im Konto, die nicht von ihm sind, fasst er nicht an (der Coin wird ausgelassen). Not-Stopp wie auf
    DEXen: er schließt alle Positionen. Im Testmodus rechnet er auf dem Papier mit den Kursen und dem Funding von
    Hyperliquid.
  - **Ab 1.51.0:** Der Stop steht gleich nach der Order an der Börse (nicht erst beim nächsten Blick). Liegt der
    Liquidationspreis näher als der Stop (Marge über das ganze Konto: andere Positionen oder weniger USDC darin),
    setzt der Bot den Stop 3 % vor die Liquidation. Kommt die Antwort auf eine Order nicht an (Netz weg), merkt er sich
    die Order vorher und übernimmt beim nächsten Blick die Position, die sie im Konto gemacht hat, statt sie für fremd
    zu halten. **„Alle Positionen schließen“** auf seiner Karte schließt alles sofort (nur reduzierend, mit
    Fingerabdruck/PIN); danach nimmt er kein echtes Geld mehr, bis du es wieder erlaubst. Löschst du den Bot mit offenen
    Positionen, bleiben sie auf Hyperliquid offen (mit ihren Stops); der Dialog sagt das.
  - **Ab 1.53.0:** Muss ein Stop wandern (näher an den Kurs oder vor die Liquidation), setzt der Bot erst den neuen und
    löscht den alten erst, wenn der neue an der Börse steht. Vorher löschte er zuerst: Scheiterte das Setzen (Netz,
    Ablehnung), stand die Hebel-Position bis zum nächsten Blick ohne Stop da.
  - **Gemessen** (22.12.2026 mit Regel 3, Tageskerzen und stündliches Funding von Hyperliquid, Kosten 0,1 % je Order;
    vor Mai 2023 kennt Hyperliquid kein Funding, dort mit seinem Grundsatz von 0,01 % je 8 Stunden gerechnet), 9 Coins,
    ab Juli 2021, Gesamtergebnis (größter Rückgang):

    | | Ruhig | Normal |
    |---|---|---|
    | DEXen ohne Hebel | +107 % (29 %) | +142 % (42 %) |
    | Perps 1× | +79 % (31 %) | +104 % (43 %) |
    | Perps 2× | +158 % (53 %) | +143 % (72 %) |
    | Perps 3× | +119 % (74 %) | +47 % (91 %) |
    | Perps 1× mit Shorts | +136 % (35 %) | +106 % (55 %) |
    | Perps 2× mit Shorts | +300 % (61 %) | +97 % (83 %) |
    | Perps 3× mit Shorts | +327 % (79 %) | −57 % (97 %) |

    Ab 2025 (fallender Markt, Ruhig): DEXen +20 % (13 %), Perps 1× mit Shorts +74 % (13 %), 2× mit Shorts +184 %
    (25 %). (Die Messung vom 19.12.2026 mit der alten Regel kam ab Juni 2021 auf +77 % ohne und +88 % mit 2× Hebel.)
    Engere Stops kosteten in jeder Messung mehr, als sie brachten; eine Liquidation gab es bei höchstens 3× und
    mehreren Coins nie. **Ehrlich gesagt:** Hebel macht die Rückgänge zwei- bis dreimal so tief, und was vorher gut
    ging, sagt wenig über die Zukunft. Nicht am Gerät und nicht mit echtem Geld geprüft (Orders, Hebel und Stops nur
    gegen Hyperliquids eigene Signatur-Beispiele und eine nachgespielte Börse).

#### Lern-Trader nach Marktzyklen (ab 1.70.0)

Der Lern-Trader ist neu gebaut. Er rät nicht mehr, welches Muster gleich klappt, sondern lernt, **in welcher Marktphase es sich lohnt, dabei zu sein**.

- **Regel:** Er kauft, wenn der Kurs des Coins und der von Bitcoin über mindestens zwei ihrer drei Durchschnitte (40, 80, 160 Tage) liegen. Er verkauft, sobald der Coin nur
  noch über einem liegt oder Bitcoin über keinem. Ein Notstopp liegt 30 % unter dem Kaufkurs. Stark schwankende Coins bekommen weniger Einsatz.
- **Wissen:** Er bringt mit, was auf jede der 48 Marktphasen folgte (63 Coins seit 2014), und lernt jede Woche aus zwölf großen Coins dazu. Brachte eine Phase bisher
  nichts, wartet er. „Was er über Marktphasen weiß“ zeigt die Karte.
- **Fehler:** Jeder Verlust bekommt eine Ursache (Fehlstart, Kurssturz, Gewinn abgegeben, Bitcoin gekippt, Trend versandet). Für häufige Ursachen prüft er ein
  Gegenmittel an zwölf Coins und übernimmt es nur, wenn es in beiden Hälften der Zeit mindestens 3 Punkte im Jahr und bei 60 % der Coins besser war. Bisher hielt keins stand.
- **Fehlt nur kurz etwas** (Guthaben, Tageslimit, günstiges Gas), wartet der Kauf bis nach dem nächsten Tagesschluss, solange der Trend gilt (ab 1.70.1; vorher lief der ganze
  Trade dann auf dem Papier). „Stand“ auf der Karte sagt, worauf er gerade wartet.
- **Rechnet** einmal am Tag nach dem Tagesschluss, den Notstopp prüft er bei jedem Durchlauf. Level, Budget, Limits und Modi wie bisher; echtes Geld ab Level Trader, ohne
  Wartezeit auf eigene Trades (die Regel ist nicht aus Hunderten ausgesucht).
- **Bots von früher** laufen unverändert weiter. „Umstellen“ auf der Karte beginnt ein neues Buch nach Marktzyklen; hält der Bot noch Token aus einem echten Trade,
  verkauft er sie zuerst.

**Gemessen** (Tageskerzen von Hyperliquid, 0,3 % Kosten je Tausch, Dezember 2026):

| | im Schnitt | Coins im Plus |
|---|---|---|
| bekannte Einstiege (bis 1.69.0), 60 Coins, zweite Hälfte ihrer Kerzen | −18 % | 5 |
| nach Marktzyklen, dieselben Coins und Zeiten | +12 % | 25 |
| nur halten | −54 % | 8 |

13 große Coins seit 2020: im Schnitt +24 % im Jahr (Halten +6 %), bei 11 von 13 besser als Halten; ab Juli 2024, einem Zeitraum, der bei der Auswahl nicht zählte, +18 % (Halten −12 %).
**Ehrlich gesagt:** Der tiefste Punkt lag je Coin im Schnitt 61 % unter dem Höchststand davor, rund zwei von drei Trades verlieren, und über alle 60 Coins verlor der mittlere
Coin trotzdem leicht. Der Portfolio-Trader folgt demselben Trend über mehrere Coins zugleich und schwankt weniger. Nicht am Gerät und nicht mit echtem Geld geprüft.

#### Lern-Trader mit bekannten Einstiegen (ab 1.25.0, bis 1.69.0 der einzige Weg)

Im Formular unter „Wie er lernt“ → „Nach bekannten Einstiegen (Muster)“.

Der Lern-Trader handelt einen Token (z. B. ETH, cbBTC, AERO, HYPE) gegen einen Stablecoin, nur Kaufen und
Verkaufen: kein Hebel, kein Leerverkauf. Er rät nicht, er misst.

**Was er in der Messung brachte (steht ab 1.60.0 auch auf der Karte):** Im Rückblick über 33 Coins (Tageskerzen, 0,3 %
Kosten je Tausch) lag er im Mittel 17 % im Minus, nur 4 Coins waren im Plus, und keiner erreichte das Level „Trader“ für
echtes Geld. Er blieb also auf dem Papier, und so soll es dann sein. Für echte Gewinne ist der Portfolio-Trader die
bessere Wahl.


- **Bibliothek:** 344 Varianten bekannter Einstiege (Trendfolge wie EMA-Kreuz und Donchian-Ausbruch, Rückkehr zum
  Mittel wie RSI und Bollinger, Kerzenmuster, Fibonacci), je mit üblichen Parametern und Ausstiegen (Stopp unter dem
  Einstieg nach ATR, Ziel, nachlaufender Stopp, Zeitlimit).
- **Kerzen:** von Hyperliquid für die großen Coins (bis 2.500 Kerzen), sonst vom größten DEX-Pool des Tokens bei
  GeckoTerminal (ab 25 Tsd. $ Liquidität). Kerzen von 1 Stunde, 4 Stunden oder 1 Tag; der Bot lernt etwa 90 Sekunden
  nach dem Schluss jeder Kerze.
- **Lernen:** Jede Variante wird mit Kosten (0,3 % je Kauf und Verkauf) an allen Kerzen getestet. Nur Trades nach dem
  Start zählen als echter Test, alte zählen mit der Zeit weniger, und ein Backtest-Trade zählt nur 0,3. Er handelt die
  Variante mit der besten vorsichtig geschätzten Rendite je Trade, und nur, wenn diese nach Kosten über null liegt.
  Ein kleines Modell lernt dazu, wann Signale eher scheitern; es darf erst mitreden, wenn es nachweislich besser rät.
- **Rückblick:** Ein neuer Bot spielt zuerst die Vergangenheit Kerze für Kerze durch (was er gelernt und verdient
  hätte, wenn er damals gestartet wäre) und startet mit dem Level, das ihm das gibt; die Kurve auf der Karte zeigt sein
  Buch gegen „Token halten“.
- **Level:** Rookie (nur Papier) → Lehrling (10 Trades mit Gewinn nach Kosten, Papier) → **Trader** (20 Trades, zu
  95 % sicher besser als Zufall, Profitfaktor 1,3: echtes Geld, höchstens 25 % des Kapitals je Trade) → Profi
  (40 Trades, 97,5 %, 1,4: 50 %) → Glory (80 Trades, 99 %, 1,5: bis 100 %, höchstens ein Viertel-Kelly, mindestens
  10 %). Fällt das Buch zurück, verliert er das Level wieder. Echtes Geld zusätzlich erst nach 5 eigenen Trades seit
  dem Anlegen (der Rückblick allein reicht nicht).
- **Budget:** Du weist ihm Geld zu („Budget ändern“ auf der Karte); er handelt nur damit und mit dem, was er damit
  verdient. Gewinne erhöhen sein Kapital, Verluste senken es; andere Bots lassen das Budget in Ruhe.
- **Schutz:** Stopp, Ziel und nachlaufender Stopp einer offenen Position prüft er bei jedem Durchlauf (im Hintergrund
  etwa jede Minute) und verkauft sofort, auch über der Gasgrenze. Liegt sein Buch nach einem Trade mit echtem Geld
  mehr als erlaubt unter dem Höchststand (Standard 25 %), stoppt das echte Geld, bis du ihn neu startest
  (Bearbeiten → Speichern). Limits wie bei allen Bots (Standard 1.000 $ je Aktion, 3.000 $ am Tag).
- **Modi:** Im Testmodus handelt er immer nur auf dem Papier, auch als Trader. „Vorher fragen“ schlägt jeden echten
  Kauf und Verkauf vor (gilt eine Stunde), „Automatisch“ handelt allein.

Ehrlich gesagt: Bekannte Einstiege haben nach Kosten meist keinen dauerhaften Vorteil. Findet der Bot keinen,
bleibt er auf dem Papier, und das ist gewollt. Geprüft im App-Test mit echten Tauschen auf einer lokalen Chain
(Kauf mit 25 % des Kapitals, Verkauf am Stopp, Verlust im Kapital und im Buch), nicht mit echtem Geld.

So schützen sich die Bots:

- **Limits je Bot:** höchstens je Aktion und je Tag in Dollar, dazu höchstens 24 Aktionen am Tag. Ist das Limit
  erreicht, meldet sich der Bot einmal und macht am nächsten Tag weiter. Was schützt oder nur Geld hereinholt
  (Positionen schließen, Positions-Schutz, Not-Stopp, Abholen) hält kein Limit auf (seit 1.51.0), ab 1.53.0 auch
  Stop-Loss und Trailing-Stop nicht: Sie verkaufen in Schritten von „Höchstens je Aktion“, aber ohne auf das Limit
  des Tages zu warten (vorher konnte ein großer Stop bei fallendem Kurs bis zum nächsten Tag stehen bleiben). Bis
  1.52.0 konnte eine Order, die größer war als das Limit des Tages, nach dem ersten Teil mit „Beendet: kein … mehr im
  Wallet“ enden (der Rest von 0,1 % unter dem Limit galt als leeres Wallet); jetzt wartet sie auf den nächsten Tag.
- **Tauschen** über denselben Weg wie im Reiter Swap (direkte Pools aller DEXe, KyberSwap, Velora; der beste nach
  Gas). Verlöre ein Tausch deutlich mehr Wert, als die Slippage erlaubt, tauscht der Bot nicht. Kostet das Gas mehr
  als 5 % des Betrags (beim Gas-Wächter 15 %), lässt der Sparplan den Kauf aus.
- **Rücksicht auf die Positionen:** Läuft auf der Chain ein Rebalance, warten die Bots. Was die Positionen als Rest im
  Wallet halten, fassen sie nicht an, und vom Gas-Coin bleibt genug für etwa 20 weitere Tausche.
- **Gasgrenze der Chain** (Optionen → Netzwerke): darüber warten die Bots, außer Stop-Loss, Trailing-Stop und
  Gas-Wächter, die nicht warten dürfen.
- **Nach 5 Fehlern in Folge** schaltet sich ein Bot aus und meldet sich. **Ab 1.53.0 nicht ohne Netz:** Antwortet
  die Chain des Bots nicht (Flugmodus, Funkloch) oder drosselt bzw. stört ein Dienst (Hyperliquid, Merkl: keine
  Verbindung, HTTP 429 oder 5xx), zählt das nicht als Fehler. Der Bot versucht es nach 2, 5 und dann alle 10 Minuten
  wieder, die Karte zeigt „Keine Verbindung (seit …)“, nach einer Stunde kommt eine Meldung und, sobald es wieder
  geht, „Verbindung wieder da“. Vorher schaltete sich jeder Bot (auch der Positions-Schutz) nach gut 5 Stunden ohne
  Netz ab, z. B. nachts im Flugmodus.
- **Je Chain getrennt (ab 1.53.0):** Gas-Wächter und Ernte-Bot prüfen jede Chain für sich. Scheitert eine (kein Weg
  zum Tauschen, ihr Knoten oder Merkl antwortet nicht), steht der Grund in der Karte und die anderen Chains kommen
  trotzdem dran; ein Fehler des Bots ist es nur, wenn keine Chain ging. Vorher hielt eine Chain alle an.
- **Lange Listen:** Bots, die ein Durchlauf wegen seiner Zeit nicht mehr erreichte, kommen im nächsten zuerst.
- **Not-Aus:** Der Schalter „Bots aktiv“ oben im Reiter hält sofort alle Bots an, offene Vorschläge verfallen. Wieder
  einschalten geht nur mit Fingerabdruck/PIN.
- Die Bots laufen zusammen mit dem **„Bot im Hintergrund“** (Übersicht): nach jeder Prüfung der Positionen, im
  Hintergrund also etwa jede Minute. „Jetzt prüfen“ an einem Bot geht immer.
- Meldungen kommen als Benachrichtigung und, wenn eingerichtet, über Telegram. Was ein Bot getan hat, steht in seinem
  Verlauf, im Protokoll und im Verlauf der Wallet (mit Link zum Block-Explorer). „Wallet entfernen“ löscht auch die
  Bots.

Bewusst nicht dabei: **Arbitrage und MEV** (dort gewinnen Profis mit eigenen Servern direkt an den Knoten, eine
Handy-App käme immer zu spät), **Memecoin-Sniping** (die meisten neuen Token sind Betrug, der Verlust ist fast sicher)
und **Copy-Trading** (die Tausche fremder Wallets kämen später und teurer an als beim Original).

**Wie sinnvoll sind die Bots?** (Prüfung für 1.16.0)

| Bot | Bewertung |
|---|---|
| Zins-Optimierer | sinnvoll: Stablecoins, die im Wallet liegen, verdienen Zinsen ohne Verlust durch Preisbewegung; gewechselt wird nur, wenn der Mehrertrag das Gas klar deckt |
| Ernte-Bot | sinnvoll, wenn Merkl-Rewards anfallen (z. B. bei Morpho); kleine Beträge lohnen wegen des Gases nicht, deshalb die Schwelle |
| Sparplan | sinnvoll als Disziplin (Kauf zu vielen Kursen); er schlägt den Markt nicht |
| Kurs-Order | Kauf-Limit, Gewinnmitnahme und Preisalarm sinnvoll; Stop-Loss und Trailing-Stop sind kein Stop an einer Börse (Prüfung etwa jede Minute) |
| Gas-Wächter | sinnvoll: Bot und Positionen stehen nie ohne Gas da |
| Positions-Schutz | die wichtigste Ergänzung: Das meiste Geld liegt in den Positionen, und bei einem Kurssturz kauft der Rebalancer sonst immer wieder den fallenden Token nach |
| Pool-Wechsler (1.56.0) | sinnvoll für Positionen, die länger laufen: Der größte Hebel einer Position ist ihre APR, und die unterscheidet sich zwischen Pools desselben Paars oft um Dutzende Prozentpunkte |

Geprüft und nicht gebaut: Grid-Trading (eine konzentrierte Position ist schon ein Raster aus Kauf- und
Verkaufskursen), Hebel und Kredit-Schleifen (Liquidation bei einem Kurssturz), Funding-Arbitrage (braucht Perps oder
eine Börse), dazu die schon genannten Arbitrage, Sniping und Copy-Trading.

**Was du wissen solltest:** Die Bots handeln mit echtem Geld. Lass einen neuen Bot ein paar Tage im Testmodus laufen
und setze die Limits klein. Kurs-Orders prüfen nur, wenn die App läuft (im Hintergrund etwa jede Minute, im
Tiefschlaf von Android auch seltener). Ein Stop-Loss ersetzt deshalb keine Order an einer Börse: Bei einem schnellen
Kurssturz verkauft er unter dem Auslösepreis.

### Sicherheit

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

### Play-Protect-Warnung beim Installieren

Google Play Protect warnt bei Apps, die nicht aus dem Play Store kommen und die Google nicht kennt (Meldungen wie
„Diese App ist Play Protect unbekannt“ oder „Play Protect hat diese App noch nie gesehen“). **Diese Warnung kommt
von Google und lässt sich nicht im Code der App abschalten.** Die App vermeidet aber alles, was Google zum
Blockieren bringt: kein Zugriff auf SMS, keine Bedienungshilfen, kein Benachrichtigungszugriff, Ziel-Android-Version
aktuell (API 36). Was hilft:

1. Beim Installieren „App scannen“ bzw. „App zur Sicherheitsprüfung senden“ tippen, wenn der Dialog es anbietet.
2. **Ab 2027** will Android weltweit nur noch Apps bestätigter Entwickler ohne Umweg installieren (für Deutschland nennt
   Google am 22.12.2026 noch keinen Termin). Ohne Registrierung geht es dann über einen einmaligen Ablauf in den
   Entwickleroptionen des Handys mit 24 Stunden Wartezeit. Mit Registrierung: Konto „Full distribution“ in der Android
   Developer Console (einmal 25 $, Ausweis und Adressnachweis), dort Paketname `de.aerobot.rebalancer`, Zertifikat und
   eine Nachweis-APK. Das kostenlose Konto „Limited distribution“ nimmt nur Paketnamen, die es auf Android noch nie gab,
   und scheidet deshalb aus. Schritte in `notes/anleitung-nutzer.md`. Ob die Registrierung die Play-Protect-Warnung
   beendet, sagt Google nicht.
3. Wird die App fälschlich als schädlich eingestuft, kann man bei Google Einspruch einlegen (Formular „Play Protect
   appeal“); dafür braucht es die SHA-256 der APK, sie steht in `release/aero-bot.apk.sha256`.

### Grenzen

- Die Android-App läuft ab Android 8. Auf dem iPhone lässt Apple keine App dauerhaft im Hintergrund laufen und
  selbst Transaktionen senden. Für iPhone und iPad gibt es die Web-App (siehe „iPhone und iPad“), die nur prüft,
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

### Selbst bauen

Voraussetzungen: Node.js 20.12 oder neuer, JDK 17 und das Android-SDK (Plattform 36, Build-Tools 35).

```bash
git clone https://github.com/hanoi96international-gif/Trading-bot-.git
cd Trading-bot-
npm ci
cd android
echo "sdk.dir=/pfad/zum/android-sdk" > local.properties
./gradlew assembleRelease
```

Die APK liegt dann in `android/app/build/outputs/apk/release/`. Die Oberfläche (`npm run build:web`) wird
dabei mitgebaut. Zum Signieren eine Datei `android/keystore.properties` anlegen und den Keystore
daneben legen (`android/aero-bot-release.jks`). Beide gehören nicht ins Repository, `.gitignore` hält sie
heraus. Ein relativer Pfad bei `storeFile` zählt ab `android/app/`:

```properties
storeFile=../aero-bot-release.jks
storePassword=…
keyAlias=aerobot
keyPassword=…
```

Updates lassen sich nur mit **demselben** Keystore installieren. Geht er verloren, muss die App deinstalliert
und neu eingerichtet werden.

## iPhone und iPad (Web-App, ab 1.19.0)

Apple erlaubt Apps außerhalb des App Stores nur mit Entwicklerkonto. Deshalb gibt es Conan Money für iPhone und iPad
als **Web-App**: dieselbe Oberfläche und derselbe Bot wie in der Android-App, geladen von GitHub Pages und auf dem
Home-Bildschirm wie eine App.

### Installieren

1. Auf dem iPhone in **Safari** öffnen:
   **[hanoi96international-gif.github.io/Trading-bot-](https://hanoi96international-gif.github.io/Trading-bot-/)**.
2. Unten auf **„Teilen“** (Quadrat mit Pfeil) tippen, dann **„Zum Home-Bildschirm“** und „Hinzufügen“.
3. Conan Money ab jetzt **nur über das neue Symbol** öffnen. Nur dort bleiben die Daten dauerhaft gespeichert
   (Safari löscht die Daten normaler Webseiten nach einigen Wochen ohne Besuch), und nur dort sind
   Benachrichtigungen möglich.

Voraussetzung ist iOS bzw. iPadOS 16.4 oder neuer; Face ID zum Entsperren braucht iOS 18.

### Tresor: Passwort und Face ID / Touch ID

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

### Was anders ist als auf Android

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
  Safari, ohne die Wallet der App. Anmelden geht dort über **WalletConnect** (siehe „Mit Seiten verbinden“ oben):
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
- **Positionen (ab 1.22.0, bei jedem Start ab 1.25.0):** Bei jedem Start (und nach mehr als einer halben Stunde im
  Hintergrund) sucht die App alle Positionen der Wallet auf allen DEXen und Chains, auch die gestakten, und übernimmt
  neue im Modus „Nur beobachten“ (bis 1.24.2 nur beim ersten Start ohne Positionen, bis 1.21.1 nur von Hand). Ab
  1.23.0 erscheinen gefundene Positionen gleich je DEX (Aero zuerst), und der Knopf nennt den DEX, den die Suche
  gerade fragt. Die Positionen der Solana-Wallet sucht die App ab 1.25.0 über Jupiter (der Solana-Knoten der
  Web-App liefert die Token-Konten nicht); sonst fügst du sie über ihre Adresse hinzu.

Positionen, Einstellungen und Protokoll liegen nur auf dem Gerät (IndexedDB von Safari). Eine Wallet, die schon in
der Android-App läuft, kannst du zusätzlich auf dem iPhone eintragen. Lass aber nicht beide Bots dieselben
Positionen verwalten: Stelle sie auf einem der beiden auf „Beobachten“.

## Bot auf einem Rechner (Kommandozeile)

### Was du brauchst

- Einen Rechner, der **rund um die Uhr läuft**: einen kleinen Server (VPS, ab ca. 5 € im Monat),
  einen Raspberry Pi oder einen PC ohne Energiesparmodus. GitHub Actions eignet sich nicht,
  geplante Läufe starten dort oft Stunden zu spät.
- **Node.js 20.12 oder neuer** (am besten die aktuelle LTS-Version von [nodejs.org](https://nodejs.org)).
- Eine Position auf **aero.xyz**. Alte Positionen von Aerodrome oder Velodrome laufen über die alten
  Verträge und müssen zuerst auf aero.xyz migriert werden. Für die findet der Bot sonst nichts.
  (Das gilt auch für die App.)

### Einrichten in 6 Schritten

```bash
# 1. Repository herunterladen (oder als ZIP von GitHub) und in den Bot-Ordner wechseln
git clone https://github.com/hanoi96international-gif/Trading-bot-.git
cd Trading-bot-

# 2. Abhängigkeiten installieren
npm install

# 3. Einstellungen anlegen (Windows: copy .env.example .env)
cp .env.example .env
chmod 600 .env        # nur du darfst die Datei lesen (Linux/macOS)
```

4. `.env` mit einem Texteditor öffnen und mindestens `RPC_URL`, `PRIVATE_KEY` und am besten
   `POSITION_ID` eintragen. Die Positionsnummer siehst du auf aero.xyz bei deiner Position (z. B. `#12345`).
   `TESTMODUS=ja` erst einmal so lassen.
5. Einmal prüfen, ob alles stimmt:

   ```bash
   npm run status
   ```

   Der Bot zeigt Position, Preis und Bereich. Ist die Position gerade aus dem Bereich, listet er auf,
   was er tun würde. Er sendet dabei nichts.
6. Bot im Testmodus ein paar Stunden oder Tage beobachten lassen (`npm start`). Wenn seine Pläne
   vernünftig aussehen: in der `.env` `TESTMODUS=nein` setzen und neu starten. Ab jetzt handelt er selbst.

**Tipp:** Fang mit einem kleinen Betrag an und schau dir die ersten echten Rebalances genau an
(jede Transaktion steht mit Link zum Block-Explorer im Log).

### Dauerhaft laufen lassen

Auf einem Linux-Server geht das am einfachsten mit **pm2**, das den Bot nach Abstürzen und Neustarts
des Servers automatisch wieder startet:

```bash
npm install -g pm2
pm2 start npm --name aero-bot -- start
pm2 save
pm2 startup          # zeigt einen Befehl an, den du einmal ausführst
pm2 logs aero-bot    # Log ansehen
```

Ist die RPC beim Start noch nicht erreichbar (etwa direkt nach einem Neustart des Servers), versucht der
Bot es im Prüfintervall weiter, statt sich zu beenden. Nur bei einer falschen Einstellung hört er auf (mit
Exit-Code 1).

Auf einem Windows-PC: Fenster mit `npm start` offen lassen und den Energiesparmodus abschalten.

Es darf **immer nur ein Bot pro Position** laufen, auch nicht Rechner und App gleichzeitig. Auf demselben
Rechner verhindert der Bot einen zweiten Start selbst.

Beenden mit **Strg+C**: Der Bot schließt den laufenden Schritt sauber ab. Mitten im Rebalance
unterbrochen? Einfach wieder starten, er macht weiter. Lösche `zustand.json` nicht, solange ein
Rebalance offen ist.

### Alle Einstellungen

| Einstellung | Standard | Bedeutung |
|---|---|---|
| `RPC_URL` | – | Zugang zur Chain, z. B. `https://mainnet.base.org` |
| `PRIVATE_KEY` | – | Privater Schlüssel des Bot-Kontos |
| `TESTMODUS` | `ja` | `ja` = nur beobachten und Pläne zeigen, `nein` = wirklich handeln |
| `POSITION_ID` | leer | Nummer der Position; leer = automatisch suchen |
| `POOL_ADRESSE` | leer | grenzt die automatische Suche auf einen Pool ein (findet dann auch gestakte Positionen) |
| `RANGE_BREITE_PROZENT` | leer | Range beim Rebalance: ±x % um den Preis; leer = dieselbe ±-Spanne wie beim Start; `auto` = die Breite mit der besten Netto-APR (Kurse von Hyperliquid) |
| `AUTO_COMPOUND_STUNDEN` | `24` | spätestens so oft Erträge wieder einzahlen (`0` = aus); `auto` (ab 1.57.0): sobald die Erträge den besten Punkt für das Gas erreichen (√(2 × Gas × Wert), frühestens alle 4 h) |
| `WARTEZEIT_SEKUNDEN` | `30` (bis 1.53.0 `60`) | so lange muss die Position ohne Unterbrechung aus dem Bereich sein, bevor der Bot handelt (das alte `WARTEZEIT_MINUTEN` gilt weiter) |
| `SLIPPAGE_PROZENT` | `0,5` | erlaubte Preisabweichung beim Tauschen und Ein-/Auszahlen |
| `PRUEF_INTERVALL_SEKUNDEN` | `30` | wie oft der Preis geprüft wird |
| `MAX_REBALANCES_PRO_TAG` | `6` | höchstens so viele Rebalances in 24 Stunden (`0` = kein Limit) |
| `MAX_GASPREIS_GWEI` | je Chain wie in der App | bei höherer Base-Fee wartet der Bot (`0` = egal). Ohne Eintrag ab 1.11.0 die Grenze der App für die Chain: 1 gwei auf Base und den anderen Aero-Chains, 5 auf Ethereum, 3 auf BNB Chain, 25 auf Avalanche, 500 auf Polygon (vorher überall 1) |
| `STAKEN` | `auto` | `auto` = wie die alte Position, `ja` = immer staken, `nein` = nie (bei Uniswap ohne Wirkung; bei PancakeSwap auf BNB Chain ab 1.31.0: in die CAKE-Farm) |
| `DEX` | `aero` | `aero`, `uniswap-v3`, `uniswap-v4`, `pancake-v3`, `sushi-v3`, `quickswap-v3`, `camelot-v3`, `pharaoh-v3`, `blackhole-clmm`, `thena-integral`, `fables`, `nest-cl`, `kittenswap` oder `hybra`; dann nimmt der Bot die Verträge der Chain aus `src/dexes.ts` (Uniswap V3: Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, Avalanche, Robinhood Chain, Unichain; Uniswap V4: dieselben; PancakeSwap: Base, Ethereum, Arbitrum, BNB Chain, dort mit der CAKE-Farm des MasterChefs, und Robinhood Chain; SushiSwap: Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon; QuickSwap: Polygon; Camelot: Arbitrum; Pharaoh: Avalanche; Blackhole: Avalanche; Thena: BNB Chain; Fables: Robinhood Chain; Nest, KittenSwap und Hybra: HyperEVM). Bei `uniswap-v4` braucht der Bot `POSITION_ID` (V4-Positionen lassen sich nicht über die Wallet finden), bei `fables` die Nummer der Range (dezimal oder `0x…`) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | leer | Telegram-Nachrichten |
| `ZUSTAND_DATEI` | `zustand.json` | hier merkt sich der Bot, woran er gerade arbeitet |
| `SWAP_PRIORITY_FEE_GWEI` | `0` | Priority-Fee für Swaps; `0` bedeutet 1 wei (siehe unten) |
| `AERO_TOKEN_ADRESSE` | je Chain | Token, in dem die Gauges auszahlen; nur in Sonderfällen nötig |

## Nachrichten per Telegram (optional)

1. In Telegram `@BotFather` anschreiben, `/newbot` senden, Namen vergeben. Du bekommst einen **Token**.
2. Deinem neuen Bot irgendeine Nachricht schicken.
3. Im Browser `https://api.telegram.org/bot<TOKEN>/getUpdates` öffnen (`<TOKEN>` ersetzen).
   Dort steht `"chat":{"id":123456789,...`. Das ist deine **Chat-ID**.
4. App: Optionen (Zahnrad auf der Übersicht) → „Bot und Telegram“ → Token und Chat-ID eintragen → „Speichern und
   Telegram testen“.
   Rechner: beides in die `.env` eintragen (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) und neu starten.

Du bekommst dann Meldungen, wenn die Position aus dem Bereich läuft, wenn ein Rebalance oder Compound
startet und fertig ist, und wenn etwas schiefgeht.

## Was du wissen solltest

- **Rebalancen kostet Geld.** Bei jedem Rebalance fallen Gas, die Swap-Gebühr des Pools und etwas
  Preiswirkung an. Und wer nach einer Kursbewegung umschichtet, macht den „impermanent loss“ endgültig.
  Je enger der Bereich, desto öfter wird rebalanciert. Ein etwas breiterer Bereich ist oft günstiger.
- **Gestakt oder nicht:** Gestakte Positionen bekommen AERO-Rewards statt Handelsgebühren. Der Bot tauscht
  die AERO beim Rebalance und beim Compound in die Pool-Tokens und legt sie wieder an. AERO, das vorher
  schon im Wallet lag, fasst er nicht an.
- **Mindest-Stakezeit:** Wer kurz nach dem Staken wieder entstakt, verliert die bis dahin verdienten AERO.
  Der Bot wartet das Ende dieser Frist ab, wenn sich das Warten lohnt (siehe „AERO-Rewards in der
  Mindest-Stakezeit“).
- **AERO-Rewards in der Mindest-Stakezeit (ab 1.11.2):** In dieser Frist meldet der Gauge 0 AERO, auch wenn die
  Position schon verdient (die Strafe von 100 % ist dort schon abgezogen). Die App liest den Betrag ohne Strafe
  selbst aus und zeigt ihn an: „Offene AERO-Rewards … · frei ab ca. 14:35“. Bis 1.11.1 stand dort 0 AERO.
  Ob Warten sich lohnt, schätzt der Bot jetzt auch aus den letzten Positionen: Bleiben sie nur kurz im Bereich,
  verlöre jede neue Position ihre Rewards in ihrer eigenen Frist ebenso. Dann wartet er die Frist eher ab, statt
  immer wieder alles verfallen zu lassen. Bei sehr engen Ranges in stark schwankenden Pools (z. B. ±1,5 %) lohnt
  eine breitere Range: Sie bleibt länger als die 50 Minuten im Bereich.
- **MEV-Steuer:** Aero kann auf Swaps mit hoher Priority-Fee eine Zusatzgebühr erheben. Der Bot sendet
  Swaps deshalb mit 1 wei Priority-Fee. Kommt so ein Swap nach 45 Sekunden nicht in einen Block, sendet er ihn mit der
  üblichen Fee neu (ab 1.28.1; vorher erst nach 15 Minuten), und die weiteren Swaps desselben Rebalance zahlen gleich
  die übliche Fee.
- **Kleine Reste** (unter 0,3 % der Position) bleiben im Wallet und fließen in den nächsten Rebalance.
- **Keine Garantie.** Smart Contracts, Börsen und dieser Bot können Fehler haben. Nutze nur Geld, dessen
  Verlust du verkraften kannst, und lass ihn zuerst nur beobachten.

## Wenn etwas nicht klappt

| Meldung | Was tun |
|---|---|
| „Keine Position gefunden“ | Nummer der Position angeben. Gestakte Positionen findet die automatische Suche nicht (am Rechner nur mit `POOL_ADRESSE`). |
| „Mehrere Positionen gefunden“ | Die gewünschte Nummer als `POSITION_ID` eintragen. |
| „Position … gibt es im Aero-Position-Manager nicht“ | Beim Hinzufügen: alte Aerodrome-/Velodrome-Position, zuerst auf aero.xyz migrieren. Oder das Netzwerk bzw. die `RPC_URL` gehört zur falschen Chain. Am Rechner: die Position wurde auf aero.xyz geschlossen, `POSITION_ID` ändern. |
| „Nicht mehr da“ an einer Position in der App | Die Position wurde auf aero.xyz geschlossen, geleert oder an eine andere Wallet geschickt. Die App nimmt sie nach ein paar Minuten von selbst heraus; sofort geht es mit „Entfernen“. |
| „gehört nicht zur Wallet“ | Der Schlüssel gehört zu einem anderen Konto als die Position. |
| „Gas gerade zu teuer“ | Der Bot wartet. Ist das dauerhaft so, die Gas-Grenze erhöhen (`MAX_GASPREIS_GWEI` bzw. in der App unter Optionen → Netzwerke, je Chain). |
| aero.xyz zeigt die Wallet nicht an | Auf aero.xyz „Connect“ antippen und „Conan Money“ oder „Browser Wallet“ wählen. Fehlt beides, den Browser mit ✕ schließen und neu öffnen. |
| „Die Transaktion würde fehlschlagen“ / „execution reverted“ | Die Chain lehnt sie ab, meist fehlt Gas-Guthaben auf dieser Chain oder ein Token. Es wurde nichts gesendet. Ab 1.54.0 steht dahinter, was es bedeutet (Freigabe oder Guthaben fehlt, Kurs weiter bewegt als die Slippage, Frist abgelaufen). Bis 1.53.0 kam die Meldung auf Ink oft direkt nach einer Freigabe: Die öffentliche RPC von Ink verteilt die Anfragen auf mehrere Nodes, und eine war einen Block hinterher und kannte die Freigabe noch nicht. Ab 1.54.0 prüft die App das am Block der eigenen Transaktion und fragt neu. |
| „Im Pool … liegt am aktuellen Kurs keine Liquidität“ | Der Pool ist leer (z. B. Uniswap V3 WETH/USDC auf Ink im Dezember 2026): Ein Tausch dort geht nicht. Eine andere Gebührenstufe oder einen anderen DEX wählen. |
| Keine Benachrichtigung nach einem Rebalance | Auf der Übersicht steht dann „Benachrichtigungen sind aus“: „Benachrichtigungen erlauben“ tippen. Sonst in den Android-Einstellungen der App unter Benachrichtigungen „Meldungen“ einschalten. |
| „Update fehlgeschlagen“ / Prüfsumme passt nicht | GitHub liefert kurz nach einer neuen Version manchmal noch die alte Datei aus. Ein paar Minuten warten und noch einmal „Jetzt aktualisieren“. |
| Neue Position erscheint nicht in der App | Die App wartet auf die Bestätigung der Transaktion. Kommt nach ein paar Minuten nichts, die App einmal ganz schließen und neu öffnen (sie prüft dann die Browser-Transaktionen nochmal), sonst unter „Vorhandene Position hinzufügen“ Netzwerk und Nummer eintragen. Bis Version 1.2.2 erkannte die App Positionen nicht, die aero.xyz beim Anlegen gleich stakt; ab 1.2.3 holt sie die der letzten 7 Tage nach. |
| „Tageslimit erreicht“ | Der Preis schwankt stark. Abwarten, eine breitere Range wählen oder das Limit unter Optionen → Bot und Telegram höher stellen (bei Ranges unter 1 % schnell erreicht). |
| „⛽ Rebalance wartet: Zu wenig ETH für Gas …“ (bis 1.56.0: „insufficient funds for intrinsic transaction cost“) | Im Wallet ist zu wenig vom Gas-Coin der Chain (ETH auf Arbitrum, Base …), und der Bot konnte keins aus dem Budget nachkaufen (dafür reichte es schon nicht mehr). Etwas ETH auf diese Chain bringen (Reiter Swap → Bridge, ein paar Dollar reichen auf L2s für viele Rebalances), dann geht es von selbst weiter (er schaut alle 5 Minuten) oder sofort mit „Jetzt weiter“. Ein Gas-Wächter (Reiter Bots) kauft ab 1.57.0 auch nach, während der Rebalance auf Gas wartet. |
| „Rebalance pausiert: 5 Fehler …“ | Nach 5 Fehlern in Folge (fehlgeschlagene Transaktionen, Ablehnungen der Chain) pausiert der Bot 5 min, bei Wiederholung länger (bis 60 min), und macht dann von selbst an derselben Stelle weiter. Häufigste Ursache: kein ETH mehr für Gas. Nach dem Beheben in der App „Jetzt weiter“ tippen bzw. am Rechner neu starten. Bis 1.9.2 hieß das „angehalten“ und blieb stehen. |
| „Mindest-Stakezeit … Warten kostet weniger“ | Kein Fehler: Ein Rebalance jetzt ließe die AERO-Rewards seit dem Staken verfallen. Der Bot fängt an, sobald die Frist vorbei ist (die Uhrzeit steht dabei). |
| „Offene AERO-Rewards … frei ab …“ / bis 1.11.1 „0 AERO“ direkt nach dem Staken | Kein Fehler: Der Gauge zahlt AERO erst nach seiner Mindest-Stakezeit aus (bei manchen Pools auf Base 1.500 Blöcke, etwa 50 min) und meldet bis dahin 0. Ab 1.11.2 zeigt die App den gesperrten Betrag mit der Uhrzeit. Entstaken oder ein Rebalance vorher lässt ihn verfallen. |
| „RPC … antwortet mit HTTP 429“ | Die öffentliche RPC begrenzt die Anfragen. Ab 1.2.4 weicht die App von selbst auf eine Ersatz-RPC aus. Kommt die Meldung trotzdem oft, eine eigene RPC-URL (Alchemy, QuickNode o. ä.) eintragen. |
| „… kommt seit 15 Versuchen nicht weiter, das Netzwerk antwortet nicht“ | Kein Internet, oder die RPC ist überlastet. Ausfälle des Netzwerks halten den Bot nie an, er versucht es von selbst weiter. Passiert das oft, eine eigene RPC-URL (Alchemy, QuickNode o. ä.) eintragen. |
| „Der Bot läuft schon“ | Es läuft bereits ein Bot mit derselben Zustandsdatei. |
| App prüft im Standby nicht | Berechtigungen in den Optionen prüfen; bei Xiaomi, Samsung & Co. den Hersteller-Hinweis befolgen. |
| Update wird nicht angezeigt | Keine Reiter unten in der App? Dann ist 1.1.0 oder älter installiert, die kennt keine Updates: die neue APK einmal von Hand installieren (siehe oben). Sonst Einstellungen → App → „Nach Updates suchen“; dort steht auch die installierte Version. |
| Update lässt sich nicht installieren | Die neue APK ist mit einem anderen Schlüssel signiert. Alte App deinstallieren (löscht Schlüssel und Einstellungen) und neu einrichten. |
| „Rebalance offen, der zu Wallet … gehört“ | Ein angefangener Rebalance stammt von einer anderen Wallet oder einem anderen Netzwerk. Zurückwechseln und fertig laufen lassen, oder die Position entfernen und neu hinzufügen. |

Am Rechner eine andere Position übernehmen: `POSITION_ID` ändern und neu starten. Das geht nur, wenn
gerade kein Rebalance offen ist.

## Für Entwickler

```bash
npm test            # Unit-Tests (Range-, Swap-, APR- und Gewinn/Verlust-Rechnung, Einstellungen, Browser-Wallet, ABI-Abgleich)
npm run check       # TypeScript-Typprüfung
npm run build:web   # Oberfläche der App bauen (dist/web, wird ins Android-Projekt kopiert)
npm run test:web    # Web-App für iPhone und iPad in Chromium prüfen (nach build:web)
npm run e2e:walletconnect   # die WalletConnect-Wallet der App gegen den offiziellen Client von WalletConnect
npm run release -- "Was neu ist" "Noch etwas"   # nach ./gradlew assembleRelease: release/ mit APK, Prüfsumme, version.json
```

**Farben (ab 1.45.0):** Die Farbschicht steht am Ende von `web/style.css` (Abschnitt „color (1.45.0)“). Jede Karte
nimmt ihre Tönung aus `--tint` (drei Zahlen „r, g, b“, damit `rgba(var(--tint), a)` geht; kein `color-mix`, ältere
WebViews kennen es nicht); eine neue Karte bekommt eine eigene Klasse und die Farbe ihres Bereichs (`--tint-blue`,
`--tint-green`, `--tint-pink`, `--tint-violet`, `--tint-cyan`, `--tint-teal`, `--tint-orange`, `--tint-gold`). Die
Reiter tragen `tab-<id>`, die Schnellknöpfe `quick-<icon>`. `scripts/preview-css.mjs` zeigt gespeicherte Seiten des
App-Tests mit dem aktuellen Stylesheet. Hintergrund `#080a13` auch in `colors.xml`, in den Java-Ansichten und im
PWA-Manifest.

Eine neue Version veröffentlichen: in `android/app/build.gradle` `versionCode` erhöhen und `versionName`
setzen, in `android/` `./gradlew assembleRelease`, dann `npm run release -- "…"` mit den Neuerungen. Das
Skript prüft die Signatur und schreibt `release/aero-bot-<Version>.apk` (ältere davon löscht es),
`aero-bot.apk`, `aero-bot.apk.sha256` und `version.json`, und setzt den Download-Link oben in dieser README
auf die neue Datei.
Sobald das in `main` ist, zeigen die installierten Apps „Update verfügbar“.

Aufbau der App: Oberfläche und Bot-Kern (dieselben TypeScript-Dateien wie beim Rechner-Bot, `src/app/`
plus `src/rebalancer.ts`) laufen in einer WebView ohne eigenen Netzzugang (Content-Security-Policy
`connect-src 'none'`, ab 1.25.0 nur der WebSocket zum Relay von WalletConnect). Netzwerk, Speicher,
Schlüssel-Tresor, Weckalarme und Hintergrunddienst kommen aus dem Java-Teil in
`android/app/src/main/java/de/aerobot/rebalancer/`.

WalletConnect (ab 1.25.0): `src/walletconnect/` ist eine eigene, kleine Wallet-Seite des Sign-Protokolls v2 (ohne
das SDK): `crypto.ts` (Link `wc:…`, X25519, HKDF, ChaCha20-Poly1305, Umschläge Typ 0/1, JWT des Relays mit
did:key), `client.ts` (Relay über WebSocket, Pairing, Session, Anfragen, Antworten, Ereignisse; Zustand im Speicher
`walletconnect`, beantwortete Anfragen merkt er sich, falls der Relay sie noch einmal liefert). `src/app/
walletconnect-ui.ts` verbindet das mit der App: Karte „Mit Seiten verbinden“, Vorschlag, und für Anfragen dieselbe
`BrowserWallet` (mit `anyPage`) bzw. `SolanaDappWallet` wie der Browser der App, mit einem Dialog der App statt des
Android-Dialogs. Die App verbindet sich nur, solange sie vorne ist; der Relay hält Anfragen bis dahin.
`e2e/walletconnect-test.ts` prüft gegen `@walletconnect/sign-client` (wie DEX-Seiten es benutzen) über einen Relay
im Speicher (`e2e/walletconnect-relay.ts`; die neueren Clients schicken Vorschlag und Zusage mit eigenen
Relay-Methoden `wc_proposeSession`/`wc_approveSession` und abonnieren das Thema dabei nicht selbst). Im App-Test
leitet Playwright den WebSocket der Seite dorthin um (`routeWebSocket` gilt nur für Seiten, die danach geladen
werden).

Portfolio-Trader (ab 1.26.0): Regel und Rückblick in `src/trading/portfolio.ts`, ausgeführt von
`src/app/bot-runner.ts` (`stepPortfolio`, `portfolioBuy`, `portfolioSell`, `portfolioBridge`), Karte in
`src/app/portfolio-ui.ts`. Ab 1.29.0: Anteile nach Schwankung (`portfolioSlots`, `SLOT_VOL_DAYS` 60, `SLOT_CAP` 2,
`CoinSignal.slot`), Analyse je Coin in `src/trading/analysis.ts` (`analyseCoin`, `fibSwing`, `analysisLines`), die
Werkzeuge des Rückblicks `PORTFOLIO_TOOLS` (`reviewPortfolio(…, tools)` → `review.tools`). Gespeicherte Tageskerzen
sind `[Zeit, Schluss, Hoch, Tief]` (vorher `[Zeit, Schluss]`); `PORTFOLIO_RULE` steht im Buch (`book.rule`), ein
Bot mit älterer Regel liest die Kerzen neu und rechnet den Rückblick neu. Ab 1.52.0 Regel 3: `TREND_DAYS` 40/80/160,
`TREND_BAND` 0,02 (`trendSides` läuft einmal über die Kerzen und hält die Seite je Durchschnitt; `Series.sides`), das
Marktlage-Werkzeug nimmt `Series.average(200)`. Perps: `syncPerps` (jetzt async) liest bei verschwundenen oder
kleineren Positionen `userFillsByTime` (`userFillsRequest`, `parseFills`, `closedByFills` in
`src/hyperliquid-perps.ts`; zuerst die Ausführungen der Stop-Order `stopOid`, sonst alle nach `book.perpsSeenAt`, dem
Ende des letzten Blicks). Sparplan ab 1.52.0: `DcaBot.remindHours` (`remindHoursOf`, ohne Wahl `defaultRemindHours`),
`DcaBot.startAt` (Termin aus dem Formular, `add`/`update` setzen `nextAt`), `BotState.funds` (`DcaFunds`, gelesen von
`watchDcaFunds`/`dcaFunds` im Runner), `remindedFor`, `shortToldFor`/`shortToldAt`; Regeln rein in `src/bots.ts`
(`dcaCovers`, `dcaWatchTimes`, `dcaNotice`, `dcaNextLook` für `wanted()`, `dcaFundsText`, `dcaTurns`), Termine als
`exactWhenText`/`countdownText` (`bot-runner.ts`), Karte `.bots-dca-next` (`dcaPlanBlock`), Hinweis der Übersicht
`.bots-short-notice` (`shortPlans`). Ab 1.30.0: freies Geld im Vault
(`PortfolioBot.parkCash`, `PortfolioBook.cash`/`interestUsd`, `parkCash`/`unparkCash`/`paperInterest`/`readCash` im
Bot-Runner, Vaults über `cashVaults` aus dem Vault-Finder), Rückblick mit Zinsen (`reviewPortfolio(…, { cashApy })` →
`review.cash`), Bitcoin immer mitgeladen (`marketRegime` → `book.market`, Werkzeug `market`), Funding aus
`metaAndAssetCtxs` (`parseHyperliquidContexts` in `src/trading/candles.ts` → `CoinSignal.funding`,
`openInterestUsd`). Gesamtguthaben über die Zeit: `src/app/worth-history.ts` (Speicher `gesamtwertVerlauf`, seit 1.68.0
Fassung 2: je Blick alle Bestände mit Menge und Kurs, dazu die Ergebnisse der Positionen aus ihren eigenen Aufzeichnungen; `compare` zerlegt die
Änderung in Ergebnis und Zahlung, `travelling` hält halbe Wege wie eine Bridge fest). `ui.ts` `worthNow` sammelt den Blick ein: Eine neue Quelle
für Geld (Chain, Dienst) muss dort hinein, sonst zählt ihr Geld als ausgezahlt.
Ab 1.30.1: eigene Anteile je Bot (`PortfolioCash.shares`, `ParkedVault.shares`; `cashShares`/`yieldShares` rechnen
Bücher älterer Versionen einmal aus, `VaultTrader.planWithdraw(…, ownShares)`, `withdraw` gibt `burned`), das freie
Geld der Portfolio-Trader ist über `spendable` → `portfolioReserved`/`workOutReserve` für alle anderen Bots gesperrt,
Zustimmung `BotRunner.setParkCash`, Anzeige `parkedBox` in `portfolio-ui.ts` (auch für den Zins-Optimierer:
`ParkedVault.inUsd`/`valueUsd`/`apy`/`earnedUsd`), `cashChoices` und `finderVault` für die Karte.
Ab 1.32.0: Quelle `PortfolioBot.source` (Formular „Geld aus“), `PortfolioBook.spots` (Dollar in anderen Stablecoins,
gebucht von `creditSpot`/`debitSpot` bei Verkauf, Bridge, Kauf, Vault), `workOutReserve` gibt je Bot `BotReserve`
(Teile, gewünscht, fehlend; erst `spots`, dann die Quelle, ohne Quelle die größten), `ownStables` begrenzt Kauf, Bridge
und Parken auf das eigene Geld, `portfolioWallet`/`walletReserved` für Karte und Wallet-Liste (einmal je Minute neu,
dann `touch`), `portfolioBudgetCheck`/`portfolioBudgetText` und `PORTFOLIO_MIN_TRADE_USD` in `src/trading/portfolio.ts`,
`PortfolioBook.parkNote`, `PORTFOLIO_CASH_MIN_USD` 10.
Ab 1.53.0:
- `act` prüft nur Pläne mit `limited` gegen `limitProblem` (seit 1.51.0).
- `stepPortfolio` fängt die Fehler eines Coins ab (`book.blocked`). Ein Fehler, nachdem schon etwas gesendet war
  (`planRuns`), beendet den Durchlauf. Andere Fehler wirft er nur, wenn sonst nichts ging.
- `unparkCash` holt die Summe aller Käufe auf einmal.
- `checkHolding` vergleicht das Buch mit dem Wallet ohne die Coins anderer Bots (`traderReserved`); ein Fehlbetrag
  zählt erst nach `PORTFOLIO_SHORT_MS`. `coinsGone` bucht ihn als Entnahme: `capitalUsd` minus Kosten, `peakUsd` minus
  Wert, `PortfolioBook.withdrawnUsd` für das Ergebnis der Karte.
- `PORTFOLIO_REVIEW_MS`: der Rückblick monatlich.
- `coinPriceNow`/`paperPrice`: Papier zum Kurs von jetzt.
- `PortfolioBook.noData`/`young` für die Karte.
- `CANDLE_LARGE_PAUSE_MS`/`CANDLE_LIMIT_WAIT_MS` (`hooks.candlePauseMs` für Tests).
- `portfolioMoves` kauft einen Coin, den er noch nicht hält, ab `minUsd` (wie `runRule`).
- `portfolioBuildDays`/`portfolioBuildText` für Formular und Karte.

Ab 1.66.0 (Risiko auf der Karte): `BotRunner.setRisk` ersetzt die Einstellungen durch `withRisk(bot, risk)` (Hebel über
1× nur mit `calm`), auch bei Pause und ausgelöstem Not-Stopp; den hebt nur `update` (das Formular) auf. Ist nur das
Risiko anders (`portfolioRuleKey`), kommen die neuen Ziele sofort aus den gespeicherten Kerzen (`storedSignals`), und
`PortfolioBook.risks` (`RiskComparison`: Ergebnis und Rückgang mit jedem Risiko über dieselben Tage, `riskComparison`)
bleibt stehen. `riskShares` rechnet für die Rückfrage den Anteil in Coins heute mit beiden. `portfolioReviewDue` holt
den Rückblick neu, wenn er älter als einen Monat ist oder die beiden Risiken fehlen. Ändert der Nutzer etwas, während
die Kerzen laden, gibt `portfolioDay` `false` zurück und verwirft das Ergebnis; `checkNow` liest den Bot nach dem
Warten neu. Für alle Bots: `act` sendet nichts, wenn der Bot während der Kursabfrage gestoppt, geändert oder gelöscht
wurde. Karte: `riskBox`/`riskDialog` in `portfolio-ui.ts`, gemessene Zahlen seit 2021 in `PORTFOLIO_RISK_LONG`.
- Rebalancer: `planSwap` zählt den Wert der Position für die Tausch-Schwelle (`DUST_FRACTION`) nur, wenn das Budget
  ohne Tausch zum größten Teil passt (`fittingValue`). `RebalanceState.deposited` trennt in `finish` einen Compound
  bzw. eine Erhöhung ohne Einzahlung („ging diesmal nichts hinein“, „ist nicht erhöht“).
- `runBot`: ein Fehler ohne Antwort des Netzes (`BotNoAnswer`, `isNoAnswer`, sonst `eth_blockNumber` der Chain mit
  15 s Frist in `noConnection`) geht an `offline()` statt `failed()` (`OFFLINE_RETRY_MS`, `OFFLINE_TELL_MS`,
  `BotState.offlineSince/offlineTries/offlineTold`, `online()`). `run` nimmt `leftOut` zuerst.
- `stepGas`/`stepHarvest` fangen den Fehler einer Chain ab (Notiz je Chain); er gilt nur, wenn keine Chain ging oder
  schon etwas gesendet war (`planRuns`).
- `cutTo` (hinter `cutToRoom` und neu `cutToAction`): ein Rest des Tages unter `ROOM_STUB_SHARE` (1 %) des Limits je
  Aktion oder ein Schnitt unter `MIN_ACTION_USD` ist `undefined` (wartet auf den nächsten Tag). Stop-Loss und
  Trailing-Stop: `cutToAction`, `limited: false`.
- Zins-Optimierer: Wechsel mit `limited: false`, freies Geld nur bis `cutToRoom` (`idleAlong`); `rememberVault`
  löscht `betterId`/`betterSince` nur bei einem anderen Vault.
- Sparplan: mit `dipBoost` und zu wenig für den 1,5-fachen Betrag der normale (`base`); `dcaFunds` zählt einen
  Rücksetzer nur nach unten.
- `perpsStops`: setzt neue Stops vor dem Löschen der alten (`place[].old`), nicht gelöschte bleiben in
  `book.stopOids` und gehen beim nächsten Blick.
- `swapRewards`: nach `MAX_SWAP_TRIES` gescheiterten Tauschen bleibt der Reward im Wallet.
Hyperliquid im Reiter „ETF & Aktien“: `src/hyperliquid-funds.ts` (Namen und Arten: erst die Tabelle nach Ticker, dann die
Kategorie, die der Betreiber angibt: `perpConciseAnnotations`; Spot-Token nur über ihre Token-Id), `src/app/hl-funds.ts`.

HyperCore (ab 1.27.0): `src/hypercore.ts` (MessagePack, Hash und Signatur der Aktionen wie Hyperliquids Python-SDK
`hyperliquid/utils/signing.py`: Überweisungen als lesbare EIP-712-Daten „HyperliquidSignTransaction“, Orders und
`evmUserModify` als „L1-Aktion“ mit Domain „Exchange“ und Chain-Id 1337; Spot-Markt, Guthaben und Orderbuch lesen,
`planCoreSwap`), Oberfläche in `src/app/hypercore-ui.ts` (`HyperCoreView`: Zeilen der Wallet, Bridge-Karte,
Tausch-Karte, Schalter der Blöcke). Ab 1.43.0 `systemAddress`, `bridgeToken` (Dezimalstellen auf HyperEVM =
`weiDecimals + evm_extra_wei_decimals` aus `spotMeta`), `crossingWei`, `toCoreTransferData`, `usdcDepositData`
(`deposit(amount, destinationDex)` der CoreDepositWallet, 4294967295 = Spot), `usdClassTransferAction` und
`parsePerpAccount` (`clearinghouseState`). Gaslimit auf HyperEVM: `fitGasLimit` und `usesBigBlocks` in `src/chain.ts`
(`eth_usingBigBlocks`, zwei Minuten gemerkt). Im Verlauf hat HyperCore die Id 1337 (wie bei Relay). Ab 1.28.0
schaltet `Chain.send` bei einem `BlockGasError`, der in einen großen Block passt, über `Chain.bigBlocks` um
(`BigBlockSwitch` in `src/chain.ts`, umgesetzt von `HyperBigBlocks` in `src/hypercore-blocks.ts`: `userRole` auf
HyperCore, bei „missing“ 0,1 HYPE an `0x2222…2222`, `evmUserModify`, warten auf `eth_usingBigBlocks`, nach der
Quittung zurück). Die Engine hält eins je Chain mit großen Blöcken (`Engine.bigBlockSwitch`, gemerkt unter
`grosseBloecke:<chain>:<adresse>`, zurückgeschaltet auch am Ende jedes Durchlaufs); der Browser der App
(`browser-wallet.ts`) und der Rechner-Bot (`src/index.ts`) nutzen dasselbe.

Hängende Transaktionen (ab 1.28.1): `Chain.sendOnce` wartet `speedUpAfterMs()` (45 s, mit großen Blöcken 150 s) auf
die Quittung und wirft dann `PendingError`. `Rebalancer.settlePending` fragt `Chain.checkPending(tx, waitMs)` (alle
Versionen: `PendingTx.replaced`; Status `pending` mit `waitsFor`, wenn eine frühere Nonce der Wallet offen ist),
beschleunigt mit `Chain.speedUp` (gleiche Nonce und gleicher Inhalt, Gebühren aus `fasterFees`; die neue Version wird
vor dem Senden gespeichert), höchstens `MAX_SPEED_UPS` mal, und ersetzt eine blockierende frühere Transaktion nach
`BLOCKED_CANCEL_MS` (`Chain.cancel`). `runRebalance` bleibt dabei im Durchlauf (`RUN_BUDGET_MS` 10 min).
`sendAndWait` (`src/app/tx.ts`) beschleunigt ebenso. `PostRpcProvider` mit `relayTransactions` (nur ohne eigene
RPC-URL, `publicRpcsOnly`) schickt `eth_sendRawTransaction` zusätzlich an die anderen RPCs der Chain. Test:
`test/speed-up.test.ts`, Szenario W in `e2e/lokaler-test.ts` (`CrashProvider.minTip`: eine volle Chain nimmt den
Tausch mit 1 wei an und baut ihn nie in einen Block ein).

Lern-Trader (ab 1.25.0): `src/trading/` (Kerzen, Indikatoren, Bibliothek der Einstiege, Backtest, Statistik, Lernen
und Level), ausgeführt von `src/app/bot-runner.ts` (`stepTrader`, `traderTrade`), Karte in `src/app/trader-ui.ts`.

Web-App für iPhone und iPad (ab 1.19.0): `npm run build:web` baut zusätzlich `dist/pwa` aus `src/app/web-main.ts`.
`src/app/web-platform.ts` spielt dort den Java-Teil: Es baut dasselbe Objekt `AeroNative` wie `NativeBridge.java`
(Speicher in IndexedDB, Netz über `fetch` mit denselben erlaubten Hosts wie `Http.java`, die DefiLlama-Liste gefiltert
wie in `Yields.java`, Benachrichtigungen und Logo-Dienst über den Service Worker `web/pwa/sw.js`, Sperre und
Bestätigen mit Face ID oder Passwort, Web Locks gegen eine zweite Instanz), danach startet `main.ts` unverändert.
`src/app/web-vault.ts` verschlüsselt den Schlüssel: ein zufälliger Datenschlüssel, verschlossen einmal mit dem
Passwort (PBKDF2-SHA256, 600.000 Runden) und einmal mit der PRF-Ausgabe eines Passkeys (HKDF), jeweils AES-256-GCM
mit dem Zweck als zusätzlichen Daten. `scripts/release.mjs` kopiert `dist/pwa` nach `docs/`, das GitHub Pages
ausliefert (Einstellung des Repositorys: Pages, Branch `main`, Ordner `/docs`). `npm run test:web` prüft die
Web-App in Chromium mit iPhone-Maßen und einem virtuellen Passkey (Tresor, Face ID, zweiter Tab, Service Worker).
Ab 1.28.1 meldet `main.ts` offene Rebalances an die Plattform (`setOperation`, Text aus `engine.openOperations()`);
`src/app/web-operation.ts` (`OperationWatch`) hält dann den Bildschirm an (Wake Lock), zeigt beim Verlassen der App
eine Erinnerung über den Service Worker und erkennt Pausen der Seite an einer Lücke im Herzschlag (5 s, ab 90 s gilt
die Seite als angehalten; Desktop-Browser drosseln versteckte Timer auf etwa einen je Minute). Eine Pause geht über
`onFrozen` als Warnung ins Protokoll der offenen Positionen (`frozenNote`). Android braucht das nicht
(`setOperation` fehlt dort, der Hintergrunddienst läuft weiter).
Ab 1.35.0 hält `src/app/web-viewport.ts` (`watchViewport`, aus `web-main.ts`) die Reiter-Leiste an der Unterkante:
Es vergleicht bei jeder Änderung von `visualViewport`, beim Scrollen, bei Fokus und Klassenwechseln von body die
Lage der Leiste mit dem sichtbaren Bereich und schiebt sie über `--bar-shift-x/-y` nach unten zurück (`barShift`,
nie nach oben, nicht bei Zoom); bei offener Tastatur (`keyboardOpen`) trägt body die Klasse `typing`, die Leiste ist
dann weg. Dazu `maximum-scale=1` in `web/pwa/index.html` und 16 px in Feldern auf iOS (`@supports
(-webkit-touch-callout: none)` in `web/style.css`), damit iOS beim Tippen nicht zoomt; `html.web-app` gibt oben
Platz für die Statusleiste. `npm run test:web` spielt den Fehler mit einem verschobenen `visualViewport` nach.
Ab 1.36.1 scrollt in der Web-App das Dokument nicht mehr (`html.web-app`: html und body 100 % hoch, `overflow:
hidden`), die Seite scrollt in `#app`. Code, der die Seite scrollt, nimmt `pageScroller()`/`scrollPage()` aus
`src/app/dom.ts` (in der Android-App das Dokument), nicht `window.scrollTo`. `watchViewport` setzt ein von iOS
verschobenes Dokument auf 0 zurück, sobald kein Feld den Fokus hat.
Die Logos der DEXe, Chains und Reward-Token ohne Logo in `@web3icons/core` schreibt `scripts/dex-logos.mjs` nach
`src/app/dex-logo-data.ts` (`DEX_EXTRA_LOGOS`, `PROTOCOL_LOGOS`, `CHAIN_EXTRA_LOGOS`); neu laufen lassen, wenn ein
DEX dazukommt (braucht icons.llamao.fi).

Solana (ab 1.21.0), ohne `@solana/web3.js` (nur `@noble/curves` und `@noble/hashes`):
- **Portfolio-Trader mit Hebel (ab 1.50.0):** `src/hyperliquid-perps.ts` (Markt aus `metaAndAssetCtxs`, Konto aus
  `clearinghouseState`, `frontendOpenOrders`; Orders wie hyperliquid-python-sdk: `perpOrderWire` mit den Schlüsseln
  `a, b, p, s, r, t`, Stop als `trigger` mit `isMarket, triggerPx, tpsl`, `updateLeverageAction`, `cancelAction`;
  Preise 5 signifikante Stellen und höchstens 6 − szDecimals Nachkommastellen; getestet mit den Signaturen aus
  `tests/signing_test.py` des SDK). `src/trading/portfolio-perps.ts`: `perpsMoves` (Ziel = `signedWeight` × Hebel ×
  Kapital, Band wie auf Spot, Wechsel long/short schließt zuerst), `perpsStopDistance`, `stopIsStale`. Rückblick:
  `reviewPortfolio(…, { perps })` mit Hebel, Shorts (`PERPS_SHORT_RULE` 'net'), Funding je Tag, Stop und Liquidation
  (alle Coins am Tagestief gegen 3 % Erhaltungsmarge). `bot-runner.ts` `stepPortfolioPerps`: Papier
  (`paperPerpsLook`/`paperPerpsFill`) oder echt (`syncPerps` gleicht Buch und Konto ab, `perpsTrade` über `act`,
  `perpsStops`), signiert mit `signL1Action` wie die HyperCore-Karte (`coreNonce` geteilt). Ab 1.51.0:
  `PortfolioBook.perpsOrder` vor dem Senden gespeichert, `takeOverLostOrder` übernimmt eine Position, die eine Order
  ohne Antwort gemacht hat (eine Ablehnung der Börse ist `CoreRefusal` und lässt nichts offen); `perpsStops` läuft auch
  gleich nach einer Order, `safeStopPx`/`stopBeyondLiquidation` halten den Stop 3 % vor der Liquidation;
  `BotRunner.closePerps` („Alle Positionen schließen“) über den Not-Stopp-Weg.
- **Keine doppelte Aktion (ab 1.51.0):** `BotRunner.act` speichert vor `plan.run` `state.inFlight` (Titel, Dollar, Chain,
  Nonce `latest` der Wallet; nicht für Hyperliquid, dort `perpsOrder`), gelöscht nach dem Buchen oder bei einem klaren
  Fehler; nur „Keine Bestätigung“ lässt ihn stehen. `step` ruft zuerst `settleInFlight` (Nonce gleich → weiter, offene
  Transaktion → warten bis 30 min, neue Nonce → „Unklar, ob …“, zählt fürs Tageslimit, Sparplan nächster Termin, sonst
  30 min Pause).

- `src/solana/`: `base.ts` (Base58, Base64, compact-u16), `keys.ts` (ed25519, Ableitung wie Phantom über SLIP-0010
  m/44'/501'/n'/0', Import als Base58 oder Zahlenliste), `programs.ts` (System, Token, Token-2022, Token-Konten
  (ATA, PDA), Compute-Budget, Memo; `mintUiMultiplier` liest die Extension `ScaledUiAmount`, Typ 25, aus dem
  Mint-Konto, ab 1.47.0), `tx.ts` (Nachrichten legacy und v0 mit Lookup-Tables, lesen und bauen),
  `rpc.ts` (`SolanaRpc` über mehrere Knoten: publicnode lehnt `getTokenAccountsByOwner` ab und gibt höchstens 10
  Konten je `getMultipleAccounts`; `sendAndConfirm`), `guard.ts` (`checkMessage`: Gebühr zahlt die Wallet, sie
  unterschreibt allein, nur erlaubte Programme; `checkSimulation`: Konten der Wallet nach der Simulation).
- `src/app/solana-wallet.ts` (Guthaben, Senden; ohne Token-Konten vom Knoten die Liste von Jupiter
  `/ultra/v1/holdings`), `src/app/solana-swap.ts` (`SolanaTrader`: Jupiter, Raydium und Relay gleichzeitig,
  `SOURCE_PROGRAMS` je Quelle), `src/app/solana-ui.ts` (`SolanaView`: Karte auf der Übersicht, Modus „Solana“ des
  Reiters Swap). Der Schlüssel liegt im Tresor neben dem der EVM-Wallet (`src/app/vault-secret.ts`,
  `packKeys`/`unpackKeys`). Bridge: `relaySolanaStep` in `src/app/relay.ts`, `prepareFromSolana` in
  `src/app/bridge.ts` (Relay-Chain 792703809).
- Tests: `test/solana.test.ts` (Testvektor von SLIP-0010, die Adresse, die Phantom für die bekannte Test-Phrase zeigt, Transaktionen), `test/solana-app.test.ts` (mit
  echten Antworten von Jupiter, Raydium und Relay in `test/fixtures/`). Im App-Test spielt `e2e/solana-mock.ts`
  (`SolanaMock`) eine Solana-Chain im Speicher nach: Guthaben, Token-Konten, Simulation, Senden mit Prüfung der
  Unterschrift und ein Tausch-Programm unter der Adresse von Jupiter.

Solana-Positionen (ab 1.22.0): `src/solana/clmm-math.ts` (Q64.64, Ticks, Liquidität und Beträge wie die Programme),
`layout.ts` (Anchor-Konten und Instruktionen), `whirlpool.ts` und `raydium-clmm.ts` (Pools, Positionen, Tick-Arrays,
PDAs, Instruktionen), `clmm.ts` (`pendingEarnings`), `clmm-plan.ts` (Abholen, Abziehen, Anlegen, bei Orca Verschieben
über `reset_position_range`, Einzahlen; `rangeAround`, `swapForRange`, `depositAmounts`). `src/app/solana-positions.ts`
(`SolanaPositions`: Lesen, Suchen, Knöpfe und der Bot als Ablauf withdraw → reward → swap → deposit; jeder Schritt im
`job` gespeichert, die Transaktion vor dem Senden in `job.out`; `checkOwnSimulation`; ab 1.53.0 merkt `send` andere
Token, die eine Transaktion laut Simulation bringt, in `out.gained`, und `rewardStep` tauscht sie ab
`REWARD_SWAP_MIN_USD` über den `SolanaTrader`; `discoverMeteora` findet Meteora-Positionen über
`getSignaturesForAddress` der Wallet (ab 1.53.0 seitenweise zurück: `older`/`olderUntil` im Stand, auch über eine
Lücke von mehr als einer Seite), `getTransaction` einzeln mit `maxSupportedTransactionVersion` 1 (auf Mainnet
gibt es seit 2026 Transaktionen der Version 1, mit 0 lehnt der Knoten sie ab) und den Kopf der Konten
(`getMultipleAccounts` mit `dataSlice`, `positionHead`); Stand im Speicher `solanaMeteoraSearch`), `src/app/solana-positions-ui.ts`
(Karten, Dialoge), Speicher `solanaPositions`. Tests: `test/solana-positions.test.ts` (echte Konten eines Orca- und
eines Raydium-Pools, echte Antworten der Pool-Schnittstellen, der Bot auf einer nachgespielten Chain: Rebalance,
Absturz mitten im Rebalance, Anlegen); im App-Test liegen die Konten von Orca im `SolanaMock`. Die Instruktionen sind
an Mainnet als echte Besitzer simuliert (nichts gesendet).

Neu nach 2.1.0 (Durchsicht der ganzen App, noch nicht released): `keepFresh` (`ui.ts`, `solana-ui.ts`) fragt alle 15 Sekunden nach, was eine offene Seite beim Zeichnen anfordert; ohne das blieb eine Zahl nach einem Ausfall weg,
solange sich sonst nichts änderte. `rowOf`/`isTableOf` (`solana-positions.ts`): APR der Range von jetzt, auch gleich nach einem Rebalance. `KnownPair` (`state.ts`) und `Slot.saved` (`engine.ts`): Paar, Nummer und Verlauf einer
Position stehen auch ohne Netz da; `isGone` (dort und in `SolanaPositions`): Geschlossenes, Geleertes und Weggeschicktes zählt nicht mehr als Geld in Positionen, und seine Karte bietet nichts mehr an. `search.ts` (`searchWords`, `matchesWords`): eine Suche für Fonds, Token und Hyperliquid, kurze Wörter nur
am Wortanfang; `RWA_THEMES` mit deutschen Begriffen. `scripts/rwa-koerbe.mjs`: Körbe der Index-Token mit Gegenprobe am Preis, `basketAt` nennt den Stand. `signed.ts` `toneOf`: Farbe nach dem geschriebenen Vorzeichen. `curve-chart.ts`: eine
Kurve für alle Bots. `dom.ts`: `append` klebt Zahl und Einheit in jedem Text zusammen, `compactUsd` ist die einzige Kurzform für Dollar.

Neu in 2.1.0 (Design): Die Oberfläche hat fünf Reiter (`TABS` in `ui.ts`); DEXe, Verlauf und Optionen sind Seiten darin (`PAGES`, `finderPage`, `returnTo`). `position-card.ts`: gemeinsame Teile der Positionskarte für EVM
und Solana (`positionHead`, `rangeBar`, `positionStats`, `summaryRow`), `moreSection` („Mehr“: gebaut erst beim Öffnen, offen über das Neuzeichnen hinweg) und `headButton` (Zeilen zum Aufklappen bei Pools, Vaults und Fonds).
`home-tokens.ts`: eine Token-Liste für alle Chains (`homeRows`; zusammengefasst wird nur, was die Adresse als denselben Coin ausweist). `bots-ui.ts`: Liste nach echtem Geld (`withRealMoney`), je Bot eine Seite. Farben in
`web/style.css` unter „colors (2.1.0)“: Blau zum Antippen, Grün und Rot nur für Gewinn und Verlust, Gelb nur für Warnungen. Tests dazu: `home-tokens`, `position-card`; `e2e/suche/` ist der Zufallsklicker durch die App.
Entwurf und Regeln: `notes/design-2.1/README.md`.

Neu in 2.0.1: `TxWatch` und `afterwards` (`tx.ts`), `broadcast` (`chain.ts`): Jede Transaktion wird gemerkt, bevor sie hinausgeht; keine Antwort ist keine Ablehnung, und was durch ist, endet nie als Fehler.
`onRecord` (`wallet-history.ts`): im Verlauf ab dem Absenden; `settlePending` (`ui.ts`) sieht nach einem Neustart nach. Bots: `BotInFlight.swap`/`tx`/`parked` und `becameOf` (`bot-runner.ts`) buchen nach dem Beleg im
Block; `HalfwayError`, wenn von zwei Tauschen nur der erste durch ist. Solana: `sendSigned` und `SolanaRpcError.afterSilence` (`rpc.ts`). HyperCore: `sendAction` (`hypercore.ts`). `saved.ts` (`savedEntries`, `isPlain`:
Gespeichertes wird geprüft gelesen), `multicall.ts` (Antworten von Hand gelesen, hundertmal schneller als mit ethers), `breathe.ts` (lange Arbeit in Stücken von 8 ms), `checksum.ts`, `csv.ts`, `dollar-view.ts`
(Positionen in Dollar auch ohne Kursdienst). Tests dazu: `broadcast`, `solana-send`, `saved`, `multicall-decode`, `breathe`, `csv`, `dollar-view`, `damaged-answers`.

Neu in 2.0.0, zweite Prüfung: `numbers.ts` (`typedAmount`: getippte Beträge, überall gleich gelesen), `readable.ts` (`plainLine`, `tokenName`: Texte von Fremden in Fragen), `LockClock.java` (wann die App gesperrt ist,
mit Java-Tests), `scripts/narrow.mjs` (alle Ansichten des App-Tests noch einmal auf schmalen Handys: Rand und Kontrast), `test/page-tricks.test.ts` (womit Seiten zu täuschen versuchen),
`stages.ts` (Reiter kommen in Stufen: zuerst, was auf dem Bildschirm steht).

Neu in 2.0.0: `accounts.ts` (`Accounts`, `WalletSigner`: was eine Wallet zum Handeln braucht, hat die `Engine` und jedes weitere Konto), `accounts-ui.ts` (`AccountsView`, `Purse` = Konto mit
eigener `WalletHome`, eigenem `Trader` und Verlauf; `ui.purse()` ist das gewählte, `ui.botPurse()` das der Bots), `vault-secret.ts` (Zeile `weitere:` mit Konten und Phrase), `send-ui.ts`, `address-book.ts`,
`names.ts` (ENS über den Universal Resolver, Basenames direkt auf Base), `payment-link.ts` (`readLink`: einzige Stelle, die Codes und Links deutet), `scanner.ts` (BarcodeDetector, sonst jsQR), `token-chart.ts`,
`token-ui.ts`, `sites.ts` (hereingelassene Seiten), `tx-preview.ts` (`eth_simulateV1`), `browser-ui.ts` (Startseite, erlaubte Seiten, `browserStorage` = versiegelter Speicher), `browser-guard.ts` mit
`src/inpage/guard.ts` (Schutz für Phrase und Schlüssel, `npm run test:guard`), `incoming.ts` (Geldeingang über die Anzahl gesendeter Transaktionen), `gestures.ts`. Android: `BrowserPane` (Browser), `FraudList` und
`Hosts` (Betrugsliste, Adressen, Tracker; reine Java-Tests mit `gradlew testReleaseUnitTest`), `openWalletBrowser`, `takeLink`,
`haptic`, `share`, `copySecret` in `NativeBridge`, Kamera nur für die eigene Seite (`EngineHost.askCamera`), `res/xml/shortcuts.xml`. Der App-Test spielt die Kamera mit einem Film (`qrFilm`).
**Test-App:** `gradlew assembleTrial` baut „Conan Test“ (`de.aerobot.rebalancer.test`): neben der echten App, eigene Daten, keine Updates.

Neu in 1.70.2: `src/app/jupiter.ts` (`JupiterAccess`: alle Anfragen an Jupiter gehen durch `request`; mit Schlüssel an api.jup.ag, sonst an lite-api.jup.ag, nach dessen Abschaltung von
selbst an den neuen), `hourApr` (`pools.ts`) mit `momentShare`/`feeKept` am Gauge, `src/app/unproven.ts` (`Proven`: Hinweis an Funktionen, die noch nie mit echtem Geld liefen), `Stats.gasOpen`,
`h()` setzt `.icon-words` (Symbol vor dem Text in Knöpfen und Überschriften). Der App-Test prüft jedes Bild (`pageFaults`).

Neu in 1.70.1: `foundCoins` (`buyable.ts`) und `solanaSearch` für die Suche bei Jupiter, `patient`/`isBusyAnswer` im `BotRunner` (HTTP 429: Pause statt Fehlversuch).

Neu in 1.70.0: **Korb** `src/basket.ts` (Anteile, `buyShares`, `splitAmount`), `DcaBot.basket`/`basketEven`/`basketHold`; `stepBasket`/`buyBasket`/`endBasket` im
`BotRunner` mit `state.run` (offene Teile, über Neustarts) und `state.parts` (Gekauftes je Token), `src/app/basket-ui.ts` (Formular und Karte). **Marktzyklus**
`src/trading/cycle.ts` (Phasen, Regel `runCycle`, Wissen `learnWeeks`, Fehler `mistakeOf`, Gegenmittel `tryRemedy`), Anbindung in `learner.ts` (`learnCycle`,
`replayCycle`, `StepOptions.cycle`), `cycleInput` im `BotRunner` (Speicher `zyklus-wissen`, `zyklus-btc`), `src/app/cycle-ui.ts`. Startwissen
`src/trading/knowledge-data.ts`, neu mit `notes/lern-bot/wissen.ts`. `TraderBot.method`: ohne Angabe die alten Einstiege.

Neu in 1.69.0: **Stablecoin-Wächter** `src/pegs.ts` (Regeln, `judgePeg`), `src/app/peg-watch.ts` (Ablauf, Speicher `stablecoinWaechter`/`stablecoinStand`),
`peg-ui.ts`; `setStablePrice`/`stableRate` in `prices.ts`. **Verlust-Stop** im Positions-Schutz: `trigger: 'loss'`, `guardLoss`/`checkGuardLoss` in `bots.ts`,
`lossOf` im `BotRunner`; Auflösen in einen Dollar-Token außerhalb des Paars: `zap` (EVM, `ZapQueue`) bzw. `to` in `exitStep` (Solana, `job.dollars`,
`job.kept`). **Händler auf Solana:** `src/solana/rfq.ts` (`checkRfqMessage`, `withAmountOut`), Quelle `traders` in `solana-swap.ts` (nur mit `{ traders: true }`,
nie für den Bot der Positionen: Die Kennung der Transaktion ist die Unterschrift des Händlers und erst danach bekannt; Bots merken sich `rfq:<eigene
Unterschrift>` und finden sie mit `rpc.signedBy`). Katalog `src/rwa-traders-data.ts`, neu mit `npx tsx scripts/solana-haendler.ts`. **Steuer:** `src/tax.ts`
(rein, aus dem Kassenbuch), `src/app/tax-ui.ts`, Euro-Kurs `eur` an jeder Zeile. **Kurse nach einem Sprung:** `movedAway` (`prices.ts`) vergleicht den Preis im Pool
mit den gemerkten Dollarkursen und liest sie dann neu (`PriceOracle.again`, auf Solana `priceAgain`); vor einem automatischen Rebalance fragt der Bot
`guarded` → `BotRunner.blocksRebalance`. **Zahlen ohne Antwort:** `cardApr` (`position-card.ts`) ist die eine Regel für die APR beider Karten: Zahl, gemessen
oder „–“ mit Grund, „…“ nur beim ersten Lesen (`aprError`, `aprFailed`). `feesOf` fragt GeckoTerminal, dann DexScreener; `SolanaTokens.rescue` ersetzt Jupiter
(`rescued`, `lastUsd`). Der App-Test „Alle Datendienste aus“ prüft alle Reiter.

Karten und Geld (ab 1.68.0): `src/app/position-card.ts` enthält die Bausteine der Positionskarte (`positionHead`, `positionHero`, `rangeBlock`,
`opsRow`, `modeSection`, `compoundInfo`, `valueParts`, `eventLine`) und `shareButtons`; `slotCard` in `ui.ts` und `card` in
`solana-positions-ui.ts` bauen beide daraus: Wer das Aussehen ändert, ändert es dort für beide. Eigene Range: `rangeBelow`/`rangeAbove` am Slot,
`rangeOf`, `setRange` (`rangePercent` bleibt die gleich dichte ±Breite, `equalWidth`), Meteora über `binsAround`. `createLook` liest vor dem
Anlegen Range, Miete und fehlende Arrays; `liveApr`/`wantRanges` für „APR live“. Gewinn und Verlust: `putIn` (was Anlegen und Erhöhen aus der
Wallet nahm), `own` in `send` (Miete der eigenen Konten ist kein Geld der Position), `bookForeignFlows` (`src/pnl.ts`) für Änderungen außerhalb,
nach jeder eigenen Transaktion `touched`. **Prüfung gegen das wirkliche Vermögen:** `ONLY=result npx tsx e2e/solana-positions-test.ts`,
`e2e/solana-meteora-positions-test.ts`, `ONLY=U7 npm run e2e:uniswap` (mit `LOG=1` Schritt für Schritt).

Einstellungen und Rechnung (ab 1.58.0): `decide` in `SolanaPositions` (Wartezeit, `holdOf`: `limit` bzw. `guard`,
`compoundDue`), `src/app/solana-market.ts` (`SolanaCandles` über GeckoTerminal, `solanaRangeTable` aus Liquidität am
Preis, Gebühren und `netRange`; `AUTO_RANGE_WIDTHS` liegt in `src/range-economics.ts`), `ranges`/`rangeTable`
(`LP_FEE_SHARE`: Anteil der LPs an der Gebühr), `buySol`/`waitForSol` (`SolanaShortOfSol`, `shortOfSol` erkennt auch eine
Simulation, der SOL fehlt), Auflösen als Ablauf `kind: 'exit'` (`requestExit` macht aus einem laufenden Rebalance ein
Auflösen, `exitStep` tauscht). Der Positions-Schutz geht über `BotSolana` in `src/app/bot-runner.ts`
(`stepSolanaGuard`; Chain `SOLANA_RELAY_ID`). Umzug in einen anderen Pool (ab 1.62.0, `stepSolanaSwitch`): `findPool` holt
die Adresse zum Eintrag des Pool-Finders (Gebühr und TVL, bei Meteora der Bin-Schritt), `lookAtMove` prüft und rechnet,
`requestMove` macht daraus ein Auflösen mit `SolanaJob.move`/`back`; `moveOn` hängt denselben Slot an den neuen Pool und
geht als `create` weiter (Beträge getauscht, wenn der DEX das Paar andersherum führt), nach `MOVE_MAX_FAILURES` Runden
zurück. Tests: `test/solana-bot.test.ts` mit `test/helpers/fake-orca.ts` (echte
Konten, die Wirkung des Programms nachgespielt), Schutz in `test/bot-runner.test.ts`, in `npm run e2e:solana` ein
Rebalance mit fast keinem SOL, der Schutz gegen das echte Programm von Raydium und ein Umzug Raydium → Meteora → Raydium.

Meteora DLMM (ab 1.48.0): `src/solana/meteora-dlmm.ts` (Konten nach IDL 0.13.1, an der Chain geprüft: Paar 904 Bytes,
Bin-Array 10.136 Bytes mit 70 Bins zu 144 Bytes ab Byte 56, Position 8.120 Bytes plus 112 je Bin über 70; PDAs
`bin_array`, `bitmap`, `__event_authority`; Preis je Bin, Gebühr `feeRate`, offene Gebühren und Rewards
`positionHoldings` wie das SDK; Instruktionen `initialize_bin_array`, `initialize_position2`,
`add_liquidity_by_strategy2` mit SpotImBalanced, `remove_liquidity_by_range2`, `claim_fee2`, `claim_reward2`,
`close_position2`, `swap2`; optionale Konten als Programm-Id, Bin-Arrays als weitere Konten). `meteora-plan.ts`
(Abholen, Abziehen mit oder ohne Schließen, Anlegen, Erhöhen; Token-Konten, WSOL, fehlende Bin-Arrays;
`meteoraSwapForRange`). In `src/app/solana-positions.ts` sind `SolanaDex`, `SolanaPool` und `SolanaPosition` Vereinigungen aus
CL-Pools und Meteora (`MeteoraPool`, `MeteoraPosition`: Bins als „Ticks“, die Adresse des Kontos als `mint`);
`meteoraStep` ist der Bot (Rebalance schließt das Konto, `job.newMint` ist das neue). Paare je Token-Paar über
Jupiters Quote (`dexes=Meteora+DLMM`, `onlyDirectRoutes`), weil die Schnittstelle von Meteora (dlmm-api.meteora.ag)
nicht mehr antwortet und publicnode `getProgramAccounts` ablehnt. Tests: `test/meteora-dlmm.test.ts` (echte Konten
`test/fixtures/meteora-sol-usdc.json`), `e2e/solana-meteora-test.ts` (das echte Programm in LiteSVM mit einem
Schnappschuss von SOL/USDC Bin-Schritt 1 und SPYx/SOL Bin-Schritt 20: Einzahlen, Tausche, Gebühren, Abziehen,
Schließen, Bin-Array anlegen) und `e2e/solana-meteora-positions-test.ts` (der Bot der App gegen das echte Programm:
Anlegen, Rebalance mit neuem Konto, Compound, Erhöhen, Verringern, Auflösen, Hinzufügen per Adresse), beide Teil von `npm run e2e:solana`.

Positionen der Wallet finden (ab 1.22.0): `Engine.findAllPositions` sucht auf allen Chains und DEXen; gestakte
Positionen von Aero und up. über `src/staked-positions.ts` (alle Pools der Factory → `gauge()` → `stakedValues(owner)`,
über Multicall3; die Liste der Pools bleibt im Speicher). `autoFindPositions` in `ui.ts` (Marke
`positionSearch:<adresse>`: `done:<zeit>` oder `try:<n>`, höchstens 3 Versuche) und in `solana-ui.ts`
(`solanaPositionSearch:<adresse>`).

Ramses V3 (ab 1.21.0): `RAMSES_V3_ADAPTER` in `src/dex-adapter.ts` ist der von Pharaoh ohne PHAR-Rewards und mit
eigenem Quoter. `src/swap-quoter.ts` legt den Code von `scripts/quoter/SwapQuoter.sol` (solc 0.7.6,
`--optimize --bin-runtime`) per State-Override an `SWAP_QUOTER_ADDRESS` und ruft `quote(pool, zeroForOne,
amountIn)` mit `eth_call`; der Vertrag ruft `swap` am Pool und bricht im Callback mit Betrag und Preis ab. Das geht
mit jedem Pool im Stil von Uniswap V3 (Callback `uniswapV3SwapCallback`; nicht PancakeSwap). `e2e/uniswap-test.ts`
vergleicht ihn mit dem QuoterV2, `FORK_CHAIN=4663 FORK_DEXES=ramses-v3 npm run fork:anlegen` legt eine Position mit
den echten Verträgen an.

Name und Logo (ab 1.5.0 „Conan Money“): Der Paketname bleibt `de.aerobot.rebalancer`, sonst ließe sich die App nicht
über die alte installieren. Das Logo liegt als `src/assets/logo.webp` (Kopf der Oberfläche und Wallet-Icon nach
EIP-6963; `scripts/build-web.mjs` bündelt es als data:-URL), als App-Icon in `res/mipmap-*/ic_launcher_photo.webp`
(Hintergrundebene des adaptiven Icons), für den Startbildschirm in `res/drawable-nodpi/intro_conan.webp` und für den
Sperrbildschirm in `res/drawable-nodpi/logo_conan.webp`. Die Bilder sind ohne Metadaten gespeichert.

Mehrere DEXe: `src/dexes.ts` listet je DEX die Verträge je Chain, `src/dex-adapter.ts` kapselt, worin sie sich
unterscheiden (Pool-Schlüssel Tick-Spacing bei Aero, Gebührenstufe bei Uniswap, PancakeSwap und SushiSwap; Mint, Swap
und Quote; Gauge ja/nein). PancakeSwap V3 ist ein Uniswap-Fork; anders sind nur die Gebührenstufen (2500 statt 3000)
und der Router (der alte V3-SwapRouter mit `deadline` in den Parametern statt SwapRouter02 mit
`multicall(deadline, …)`). SushiSwap V3 ist Uniswap V3 mit dem alten V3-SwapRouter. `BOT_DEX_IDS` in `src/dexes.ts`
sind die DEXe, die der Bot verwalten kann. Der Rebalancer ruft für die V3-artigen DEXe nur den Adapter. Blackhole CLMM,
Thena Integral und KittenSwap (Algebra Integral, Pools und Positionen mit Deployer) farmen statt zu staken: `src/algebra-farming.ts`
liest die Farm eines Pools und baut die Aufrufe am Farming-Center; die Position bleibt im Wallet. PancakeSwaps
CAKE-Farm (ab 1.31.0, `src/masterchef.ts`, `DexContracts.masterChef`) nimmt das NFT dagegen auf (`safeTransferFrom` an
den MasterChef V3): Entstaken ist `withdraw(tokenId, to)` (holt die CAKE mit), Compound, Erhöhen und Verringern laufen
über die gleichnamigen Funktionen des MasterChefs (`harvest`, `collect`, `increaseLiquidity`, `decreaseLiquidity` in
einem `multicall`), ohne die Farm zu verlassen. Die Rate einer Farm ist `getLatestPeriodInfo(pool).cakePerSecond`
(mit 1e12 zusätzlicher Genauigkeit), geteilt durch `lmPool().lmLiquidity()` (die gefarmte Liquidität im Bereich);
der Pool-Finder liest alle Farmen über `poolLength`/`poolInfo(pid)` (`scanChefPools` in `src/gauge-pools.ts`).
Ab 1.33.0 liest `scanChefPools` auch das sechste Wort von `slot0` (`feeProtocol`: je 16 Bit der Anteil des Protokolls
für token0 und token1 in Zehntausendsteln, `PancakeV3Pool.swap` zieht `feeAmount * feeProtocol / 10000` ab;
`GaugePoolRead.lpFeeShare`, `GaugeAprs.lpFeeShare`). `PoolFinder.loadScreener` (`src/app/pool-finder.ts`) fragt nach
dem Lesen der Chain DexScreener nach den Farmen (`farmScreenerPools`, `dexscreenerPoolUrls`, `parseDexscreenerPools`
in `src/pool-sources.ts`); `mergePools` nimmt dann die Gebühren eines Tages über den TVL der Chain als `apyBase`.
Pools von GeckoTerminal und DexScreener (nur Volumen) rechnen die Gebühren mit `lpShare(dex, fee, chainId)`: der Anteil
der Liquidität je DEX, Chain und Stufe, am 22.12.2026 an den Pools gelesen. Ab 1.44.0 liest dieselbe Quelle die Farmen der Algebra-DEXe (`scanAlgebraFarms`: `GaugeDexTarget.algebraFarms`
mit der Pool-Liste `pools(i)` bzw. einem Aufruf, der `address[]` gibt; Prüfung über `poolByPair`/`customPoolByPair` mit
dem Deployer des Tick-Abstands, `plugin().incentive()` = virtueller Pool, `rewardRates`/`rewardReserves`/
`currentLiquidity`/`deactivated`, `communityFee` aus `globalState` → `lpFeeShare`, `GaugeAprs.farm` `'algebra'`,
`farmKeepsFees`), Hybra (`classic` mit `rewardAtPool` und `rewardShare`) und die Voter von Ramses V3 (`voter`:
`getAllPools`, `gaugeForPool`, `rewardRate(token)`, `plain` `'position'` mit `rewardsFromChain`); Adressen in
`src/app/chain-pools.ts` (`ALGEBRA_FARMS`, `RAMSES_VOTERS`). `ChainPools.addPrices` fragt das Orakel der Wallet
(`AppUi.tokenUsd`) nach Token, die die Pools nicht bewerten. `matchLlama` ordnet Pools mit Tick-Abstand ohne Gegenstück
bei DefiLlama über ein ähnliches TVL zu (±50 %). Gebühren-APR ohne Tapes (`FeeGrowthReader` in `src/apr.ts`, Uniswap, PancakeSwap, SushiSwap, up. …): Beim
ersten Lesen eines Pools sucht er im Hintergrund `feeGrowthGlobal` von vor einer Stunde (sonst 20 bzw. 11 Minuten;
Blockzeit aus zwei Block-Köpfen), die nächste Prüfung hat dann schon eine Rate; ein Knoten ohne den alten Zustand lässt
es beim Messen. Ab 1.37.0 fragt er dabei Multicall3 `getBlockNumber()` am alten Block (`blockOfCall`): Die RPCs von
HyperEVM beantworten jeden Block mit dem neuesten Zustand, der Rückblick hätte dort eine Gebühren-APR von fast 0 ergeben;
läuft der Aufruf an einem anderen Block, misst er wie ohne alten Zustand.

„APR je Range“ für Pools ohne Gauge (ab 1.35.0): `RangeReader` (`src/app/range-reader.ts`) liest für die gezeigten
Karten (`poolResults`, `depthReadable`) im Hintergrund `Trader.poolDepth` (Pool wie „Im Bot anlegen“ über
`locate`, dazu `liquidity()` bzw. `StateView.getLiquidity`, Preise über das Orakel), höchstens vier zugleich, 10 min
gemerkt (`DEPTH_FRESH_MS`), die Seite über `version` in `poolSignature`. `poolDepthGauge` (`src/gauge-pools.ts`) baut
daraus wie `gaugePoolNumbers` die Liquidität je Breite (`unitValue`, `rangeFromPercent`) und ein `GaugeAprs` mit
`plain: 'position' | 'farm'` (`plainRewards`: Algebra-Farm, Rewards an der Position, Merkl); `rangeAprBox` zeigt dann
„Gebühren“, „Rewards (…)“ bzw. „In der Farm (…)“ und „Zusammen“.

Bücher der Pools (ab 1.66.2, `src/pool-books.ts`): `PoolBooks.growth` liest den Zuwachs von `feeGrowthGlobal` (Uniswap V3 und
Verwandte), `totalFeeGrowth…Token` (Algebra) bzw. `getFeeGrowthGlobals` (Uniswap V4, StateView) seit dem Block von vor 24
Stunden. Den Block sucht es einmal über die Uhr von Multicall3 (23 bis 25 h alt gilt er weiter); ein Knoten ohne alte Stände oder
einer, der den Block übergeht (HyperEVM), wird 30 min nicht mehr gefragt, länger als 8 s wartet niemand. Für Avalanche gibt es
dafür einen eigenen Knoten (`pastRpcUrl` in `src/chains.ts`, nur mit den voreingestellten RPCs, `pastNodes` in
`wallet-home.ts`). Ohne alten Stand merkt sich `BookMemory` die Zähler der angesehenen Pools (Speicher `poolBooks`, Solana
`solanaPoolBooks`; höchstens 250 Pools, alle 8 h ein Stand) und vergleicht mit dem Stand von vor 18 bis 48 h. Das Ergebnis
geht als `growth` in `PoolDepth` bzw. `GaugePoolRead`. Tausche, die den Preis weit wegreißen, stehen im Zähler, nicht im
Verdienst einer Position: `boundsOf` sucht über die Bitmap der Ticks bis zu drei belegte je Seite jenseits von ±10 %,
`beyondOf` liest, was der Pool dahinter gezählt hat (`feeGrowthOutside`, Uniswap V4 über `getTickInfo`), `around` zieht es ab
(`near`). Ein Tick, der aufgegeben und neu belegt wurde, zählt von vorn: darüber zu wenig (deshalb gilt der größte Wert der
Seite), darunter zu viel (erkannt an `secondsOutside`; Uniswap V4 hat das nicht, dort gilt, was mindestens zwei Ticks sagen).
Algebra (ab 1.66.3): Bitmap `tickTable`, in 1.0 (QuickSwap) ein Bit je Tick-Abstand, bei Camelot und Integral eins je Tick;
`ticks` hat in Integral 6 Wörter ohne Uhr (dort gilt wie bei V4, was mindestens zwei Ticks sagen).
Für ganze Listen wird nur gefragt, wo der Zähler über dem 1,5-Fachen von `expectedGrowth` liegt; ohne `near` (Solana,
keine passenden Ticks) gilt er bis zum Dreifachen der Gebühren des Tages (`believable`). Gegen echte Positionen
geprüft in `e2e/buecher-pruefung.ts` (U6, V9, A1 und A2). `growth` wird in `liquidityUsd` zu `ranges[].bookedApr`: die APR einer kleinen
Position; `rangeApr` (`src/pools.ts`) verdünnt sie mit dem eigenen Betrag und gibt nie mehr als alle Gebühren des Pools.
Aero ohne alten Stand: `tapeGrowth` liest die Gebühren in 24 Teilen des Tages vom Pool-Tape. `usualLiquidity`/`usualStaked` sind
die mittlere Liquidität am Preis der letzten 24 h aus den Tapes. Den Anteil der Positionen an der Gebühr liest `slotFeeShare`
aus `slot0` (Uniswap V3, PancakeSwap, SushiSwap, Fluxion, Project X, HyperSwap); damit rechnet `bookedFees`
(`src/pool-check.ts`) die Gebühren des Tages. Bei QuickSwap und Camelot steht er in `globalState` (`algebraFeeShare`);
`withPoolShare` rechnet damit die Gebühren der Quelle um (KyberSwap nennt die ganzen, die anderen 85 %). Messungen und Skripte: `notes/apr-pruefung/README.md`.

Solana (ab 1.49.0): `depthReadable` nimmt Pools mit `solana`; gelesen wird über `SolanaPositions.poolDepth`
(`src/app/solana-positions.ts`, ohne Wallet über `hooks.rpc`/`hooks.tokens` der `SolanaView`). Orca/Raydium: Angebot
aus `poolsForPair` (Gebühr muss stimmen, TVL höchstens Faktor 4 daneben, `DEPTH_TVL_FACTOR`), Pool von der Chain,
`sqrtPrice` Q64.64 → Q64.96, dann `poolDepthGauge`. Meteora: `meteoraPresets` liest die Preset-Parameter v2
(`meteoraPresetAddress`, Seeds `preset_parameter2` + Index u16; `parseDlmmPreset`: Bin-Schritt @8, Base-Faktor @10,
Index @28, Potenz @30) seitenweise zu 50 bis zu einer leeren Seite und hält sie eine Woche (Speicher `meteoraPresets`);
`meteoraPairCandidates` leitet die Paar-Adressen ab ([Mints, Bin-Schritt] für alte Paare wie SOL/USDC, [Mints,
Bin-Schritt, Base-Faktor], [Preset, Mints] für neuere wie SPYx/SOL aus Preset 71; Mints nach Bytes sortiert), ohne
Treffer `jupiterMeteoraKeys`. `meteoraDepth` nimmt den Median von `binLiquidity` (x · Preis + y) der Bins aktiv ±2
(`DEPTH_BINS_EACH_SIDE`), `binDepthGauge` (`src/gauge-pools.ts`) die Bins je Breite (`binsForPercent`) mit
`GaugeAprs.bins`. Dollarkurse: Jupiter (`warmPrices` fragt die Mints der gezeigten Karten in einem Aufruf, gleiche
Anfragen teilt `SolanaTokens.info`), sonst Dollar-Stablecoins (`SOLANA_DOLLARS`), sonst TVL über die Bestände der
Tresore (`usdFromTvl`). Test: `test/solana-depth.test.ts` mit echten Konten (`test/fixtures/solana-depth.json`).

Nachgeprüfte Zahlen (ab 1.66.1, `src/pool-check.ts`, `checkedPool`): `Trader.poolDepth` liest auch die Bestände des
Pool-Vertrags (`held0`/`held1`, nicht bei Uniswap V4), seine Adresse und Gebühr, `SolanaPositions.poolDepth` die der Tresore
(ein fehlendes Konto heißt unbekannt, nicht leer) und bei Orca und Raydium die Gebühren aus deren API; `depthDollars` macht
daraus Dollar, bei Uniswap V4 zählt DexScreeners TVL (aus den Ticks nachgerechnet, es stimmt). `LiveTradingReader` (`src/app/live-trading.ts`) fragt DexScreener nach 24 h, 6 h und TVL (bis 30 Pools je
Abfrage, 5 min behalten). Unter bzw. über `SAME_TVL` (80 %) gilt das TVL der Chain, außer DexScreener stimmt der Quelle zu;
ab dem Doppelten (`SAME_FEES`) gelten die Gebühren von jetzt, nach oben nur, solange in den letzten 6 Stunden gehandelt wurde.
Liegt weniger im Pool, zählt der Handel der letzten 6 Stunden mit; auf Solana (dort zählt DefiLlama das TVL richtig) und ohne
Zahlen zum Handel verdient der Rest höchstens seinen Teil. `check.emptied` („Fast leer“): unter 1.000 $, unter 15 % (Solana
oder Handel unbekannt) oder unter der Hälfte mit weniger als der halben APR. `RangeReader.checked` hält das Ergebnis 30 min
(`CHECK_FRESH_MS`), `checkedAll` gibt `rankPools` die Liste damit; gelesen wird immer mit den Zahlen der Quelle, denn sie
unterscheiden die Pools eines Paars. Schwellen und Messung: `notes/apr-pruefung/README.md`, nachrechnen mit
`regel-probe.ts` dort. `SOLANA_LP_SHARE` (`src/pools.ts`) ist der Anteil der Liquidität an der Gebühr bei Orca und Raydium,
`takeChain` (`src/pool-sources.ts`) nimmt TVL und Rewards der Chain, wo sie mehr als ein Fünftel neben
DefiLlama liegen, `ownNumbers` rechnet Pharaoh und Ramses ganz von der Chain (`swapFee`, `lpFeeShare` aus `slot0`); ohne
Lesung fehlen deren Pools. Der Preis im Pool gegen die Dollarkurse steht in `src/pool-health.ts` (`marketGap`, `isOffMarket` ab
`OFF_MARKET` 2 % + Gebühr, nach oben und unten gleich weit): `Trader.planCreate` hängt die Warnung an den Plan, Solana
fragt `SolanaPositions.marketGap` im Dialog und nimmt erst das zweite „Anlegen“ an, `findPool` und `poorTarget`
(`bot-runner.ts`) halten den Pool-Wechsler heraus. Meteoras Paar für „Im Bot anlegen“ findet `meteoraOffers` über
Bin-Schritt und Gebühr an der Chain, Jupiter ergänzt nur (HTTP 400 = keine Route, kein Ausfall); ohne Preis für beide Token
ist das Angebot `unpriced`, nicht leer. Tests: `test/pool-check.test.ts`, `test/pool-health.test.ts`,
`test/solana-depth.test.ts`, `test/range-reader.test.ts`; live `notes/apr-pruefung/pool-vom-foto.ts` und `meteora-bestand.ts`.

Fables (ab 1.34.0, `src/fables.ts`, DEX `fables`, `FABLES_ADAPTER` = der Adapter von Uniswap V4) sind V4-Pools, deren
Hook die Liquidität selbst hält: Eine Position ist eine Range (`rangeId = keccak256(abi.encode(poolId, tickLower,
tickUpper))`) mit ERC-6909-Anteilen der Wallet, kein NFT. `FablesLedger` liest Range, Anteile, gestakte Anteile,
gebuchte Gebühren, die Claim-Fee und über das Ballot-Gate, ob der Markt gerade FABLES verdient (Registry der Pools
10 min gemerkt); die Hooks des ersten Baus (`FABLES_LEGACY_HOOKS`) haben `stake` mit vier statt fünf Argumenten und kein
`withdrawAndClaim`. Der Rebalancer hat eigene Zweige: Abziehen über den Hook (entstakt selbst), `claimFees` für die
gebuchten Gebühren, Einzahlen mit Freigabe an den Hook (nicht Permit2), Staken, FABLES abholen. `FablesStream` holt die
Beweis-Datei (`FABLES_PROOFS_URL`, eine für alle Wallets, je Durchlauf einmal) und nimmt sie nur, wenn ihre Wurzel unter
den letzten drei des Stream-Vertrags ist; abgeholt wird `kumuliert − claimedOf(keyOf(0, wallet))`. Quellen
(`StreamSource`): S3 und die Kopie auf GitHub (`FABLES_MIRROR_URL`, Teil `<erstes Byte der Adresse>.json`, geschrieben
von `scripts/fables-spiegel.mjs` im Workflow `.github/workflows/fables-spiegel.yml` auf den Branch `fables-daten`, ein
Commit, mit `-f` ersetzt); die Web-App nur die Kopie (`EngineOptions.fablesDirect` false). Ohne Datei der neuesten
Roots nimmt `owed` den höchsten Stand einer älteren Datei oder des gemerkten Blatts (`BotState.fablesProof`), wenn der
Stream dessen Root in der letzten Woche gebucht hat (`posted`: Index aus den Stunden seit der Abrechnung ± 2), als
`atLeast` ohne Claim. Positionssuche (`Engine.findFables`, nur wenn die Wallet auf 4663 schon
Transaktionen hat): `scanFablesRanges` liest die ERC-6909-`Transfer` der 13 Hooks mit `to` = Wallet (ab
`FABLES_HOOK_FIRST_BLOCK`, Fenster `FABLES_LOG_SPAN` 10 Mio. Blöcke oder die Grenze, die das RPC nennt, 500 ms Abstand,
Code 429 bis viermal nach 4 s, eigener `PostRpcProvider`; bricht das RPC ab, speichert `keep` den Stand mit `next` je
Hook), der Stand je Wallet liegt unter `fablesSuche:<adresse>` (`parseLogScan`; gelöscht mit
der Wallet); dazu, wo erlaubt, der Indexer von fables.fi (`FABLES_INDEXER_URL`). Jede Range an der Chain geprüft
(`ledger.range` zuerst am Hook aus dem Log). Uniswap V4 allgemein: Die dynamische Gebühr eines Hooks meldet StateView als 0; `UniswapV4.quote` liest sie aus
einem dritten, kleinen Kurs (`impliedFeePips`). Pool-Finder: DefiLlama-Projekt `fables`, „APR je Range“ aus
`fablesGauge` (`GaugeAprs.flatApr`: jede Breite dieselbe APR). Pools mit nativem ETH (ab 1.41.0): `meta.token0` ist WETH
(`bookToken`), Schritte `wrap`/`unwrap` (TxKind) mit `RebalanceState.wrapNative` (ETH der Operation, noch nicht
umgewandelt) und `unwrapped` (für eine Einzahlung umgewandelt). Die Schleife wandelt vor jedem Schritt außer collect,
swapReward, mint und increase um (`KEEP_NATIVE_STEPS`, `keepsNative`); der Tausch eines Rebalance oder Compounds nur,
wenn er WETH verkauft (`stepSwap`), so geht ETH ohne Umweg in die Einzahlung. `depositFables` zahlt mit `value`, `finish` geht mit offenem ETH über den
Schritt stake (der dann ohne `stakeAfter` nur beendet). Beträge: `nativeFlow` (Abziehen und Einzahlen über
`nativeBalanceChange` in `src/chain.ts`: Guthaben am Block minus am Block davor plus Gebühr, nur wenn die Wallet im Block
genau diese Transaktion hat; Gebühren aus `FeesClaimed`). Gemessene APR gestakter Anteile der letzten abgerechneten
Woche: `Engine.fablesStakedApr` aus `/api/staked-apr` (`fablesAprUrl`), in der Web-App aus der Kopie `stream/apr.json`
auf `fables-daten` (`FABLES_MIRROR_APR_URL`, `scripts/fables-spiegel.mjs`; nur, wenn sie von der letzten Woche ist).

Gebühren ungestakter Fables-Positionen im Pool-Finder (ab 1.60.0): `src/fables-fees.ts` (`readFablesFees`: Volumen von
DexScreener über die Pool-Id, mittlere Gebühr aus den `Swap`-Events der letzten 90.000 Blöcke am PoolManager, Preis und
Liquidität aus der StateView; `FABLES_LP_SHARE` 0,9), gelesen von `src/app/fables-pools.ts` (30 min gemerkt, Speicher
`fablesFees`), eingefügt mit `withFablesFees` am Ende von `compose`. Gegenprobe mit allen `Swap`-Events eines Tages
(Gebühr je Liquidität): USDG/cbBTC 371 gegen 382 %, PONS/USDG 1.786 gegen 1.735 %, ETH/USDG vorsichtiger (359 gegen 530 %).

Uniswap-V4-Positionen einer Wallet (ab 1.60.0): `src/owner-scan.ts` legt den Code von `scripts/owner-scan/OwnerScan.sol`
für einen `eth_call` an die Adresse des PositionManagers (State-Override) und liest dessen Besitzer-Mapping
(Speicherplatz 2, ERC-721 von solmate) für 20.000 Nummern auf einmal (gut 45 Mio. Gas; bei „out of gas“ halbiert), von
der neuesten rückwärts, bis `balanceOf` erreicht ist oder 60 s um sind. Der Stand je Chain und Wallet liegt unter
`v4Suche:<chain>:<adresse>` (`parseOwnerScan`; gelöscht mit der Wallet); die nächste Suche liest nur neue Nummern und den
Rest. Ohne State-Overrides am RPC gilt die alte Suche über die Logs (`findOwnedPositions`).

Seiten der DEXe (ab 1.60.0): `GECKO_PAGES` in `src/pool-sources.ts`, gelesen von `src/app/dex-pages.ts` (`DexPages`: eine
Abfrage alle 2,5 s, nach HTTP 429 einmal nach 20 s neu, eine Stunde gültig, Speicher `dexPages`). Uniswap V4 nennt dort
keine Gebühr: `v4Pool` (`src/app/main.ts`) liest den Pool-Schlüssel am PositionManager und bei Hooks, was sie nehmen.
Gebühren-Pools von Thena und KittenSwap: `hasFeePools(dex)`, Schlüssel `FEE_POOL_KEY` (1) neben dem Farm-Pool (0), eigener
Deployer in `src/dex-adapter.ts` (`THENA_FEE_DEPLOYER`, `KITTEN_FEE_DEPLOYER`, `feePools` am Adapter), `FinderPool.feePool`.
Der Kopf der drei Listen unter „Finden“ kommt aus `src/app/finder-controls.ts` (`FilterPanel`, `sortBar`, `finderPick`).

Start der App (ab 1.60.0): Die ABIs stehen als Text im Code; `lazyInterface` (`src/lazy-interface.ts`) liest einen erst bei
der ersten Benutzung und gilt überall als `Interface` von ethers. Gemessen mit sechsfach gebremstem Prozessor: Ausführen
des Skripts beim Start 185 statt 850 ms. Neue ABIs auf Modulebene immer über `lazyInterface`, nie `new Interface`. Die
eingebetteten Logos (1,6 MB) kosten beim Start nur etwa 40 ms und bleiben deshalb im Skript.

Zins-Optimierer auf Solana (ab 1.62.0): `stepSolanaYield` in `src/app/bot-runner.ts` (`SolanaBotWallet.lend`, Tausch über
`botSwap`, eigene Anteile in `BotState.vault`, nach einem Absturz gebucht in `settleSolana`). Tests in
`test/solana-orders.test.ts`.

Dollar verzinsen (ab 1.61.0): `src/solana/lending.ts` (`parseLend`) liest `lite-api.jup.ag/lend/v1/earn/tokens` über
`SolanaTokens.lend` (alle 30 min, nur mit Dollar in der Wallet), `SolanaView.lendingRow`/`lendingDialog`; getauscht wird wie
sonst über `SolanaTrader` (Jupiters Route „Jupiter Lend Earn“). Test: `test/solana-lending.test.ts` mit einer echten Antwort.

SOL staken (ab 1.60.0): `src/solana/staking.ts` (`SOL_STAKE_TOKENS`, `solStaking` aus DefiLlamas Liste, die der
Pool-Finder ohnehin lädt), Karte und Dialog in `src/app/solana-ui.ts`; getauscht wird wie jeder Token (`SolanaTrader`).

Hybra (ab 1.38.0, DEX `hybra`, `HYBRA_ADAPTER` in `src/dex-adapter.ts`, `src/hybra.ts`): Pools, Position-Manager und
Router wie Aeros erstes Slipstream (`classicGauges`), Quote mit dem eigenen Quoter, Gauges von Blackhole
(`hybraGauges`; Quelltext in code-423n4/2025-10-hybra-finance, `ve33/contracts/CLGauge/GaugeCL.sol`): `withdraw(id, 0)`
zahlt die rHYBR beim Entstaken als HYBR aus (`RewardHYBR.redeemFor`, Typ 0), `claimRewards(gauge, ids, 0)` am
GaugeManager (`DISTRIBUTION()`) ohne Entstaken, `earned(id)` nur mit dem Absender, der gestakt hat (`HybraGauges` liest
es mit `from`, „Not Staked“ heißt: nicht diese Wallet). Für viele Positionen auf einmal legt `asOwnerCall` den Code von
Multicall3 (`src/multicall3-code.ts`) für einen `eth_call` an die Adresse der Wallet (State-Override), so kommen die
Aufrufe von ihr (`hybraStakedPositions` für die Suche der App, `stakedInGauge` für den Rechner-Bot). Reward-Rate und
Ende der Periode liest `ClassicGaugeReader` bei Hybra am Pool (das Gauge hat kein `periodFinish()`), die Emissionen zählen
mit dem Satz von rHYBR (`fixedConversionRate`); der Pool-Finder rechnet mit `HYBRA_REDEEM_SHARE` (0,8).

Supernova (ab 1.39.0, DEX `supernova-cl`, `SUPERNOVA_ADAPTER` in `src/dex-adapter.ts`): Algebra Integral 1.2 wie
Blackhole (`algebraIntegralAdapter` mit einem Deployer je Tick-Spacing, keine Standard-Pools), Farm über
`src/algebra-farming.ts` (`incentiveKeys(pool)`, Key NOVA/NOVA/Pool/Nonce), Quote mit dem eigenen Quoter
(`quoteWithCode`). Pool-Finder: DefiLlamas `apyReward` gilt dort für eine Tick-Spanne; `finderPools` legt ihn als
`FinderPool.narrowReward` ab (nicht in `apy`), `poolDepthGauge` (`src/gauge-pools.ts`) rechnet daraus mit der
Liquidität am Preis (eine Tick-Spanne, an der Chain gelesen) die Rewards im Jahr, `poolRow` zeigt die APR erst danach.
Befunde und Skripte: `notes/farming-analyse.md` („Supernova CL“), `notes/farming-skripte/supernova/`.

Rewards über Aggregatoren (ab 1.39.0, `RebalancerOptions.aggregators`; App: `Engine.aggregators()` mit `KyberClient`
und `VeloraClient` über `apiRequest`, Rechner-Bot über `fetch`): `stepSwapReward` vergleicht den besten direkten Pool
(`rewardRoute`) mit den Wegen der Aggregatoren zu token0 und token1 (`aggregatorRewardRoute`, Wert in token1 zum Preis
des Pools); nur wenn ein Aggregator um `AGGREGATOR_REWARD_EDGE` (1 %) mehr bringt, baut `swapRewardWith` dessen
Transaktion (geprüft vom Client, Mindestbetrag aus der eigenen Slippage, kein `value`), gibt genau den Betrag frei und
sendet sie über `sendSwap`; Buchung wie beim Tausch im Pool. Scheitert der Bau, bleibt es beim Pool. Test: e2e-Szenario R
in `e2e/lokaler-test.ts` (ein Test-Aggregator bietet mehr als der Pool AERO/USDC, seine Transaktion tauscht über den
Router). `approveCalls`
(`src/app/tx.ts`): Freigaben von Trader und Vaults setzen eine Rest-Freigabe erst auf 0, wenn der Token (USDT auf
Ethereum) sonst ablehnt.

KittenSwap (ab 1.37.0, DEX `kittenswap`, `KITTENSWAP_ADAPTER` in `src/dex-adapter.ts`): Algebra Integral 1.2 wie Thena
(`algebraIntegralAdapter` mit den Standard-Pools, Deployer 0), Farm über `src/algebra-farming.ts` (Key aus
`incentiveKeys(pool)`, KITTEN mit WHYPE als Bonus). Ohne Quoter an der Chain nimmt `quote` den eigenen Quoter
(`quoteWithCode`); `scripts/quoter/SwapQuoter.sol` beantwortet dafür auch `algebraSwapCallback` und liest den Preis
danach aus `globalState()`.

Nest (ab 1.36.0, DEX `nest-cl`, `NEST_CL_ADAPTER` in `src/dex-adapter.ts`, `src/nest.ts`): Pools von Algebra Integral
(`globalState` mit sechs Feldern, `fee()` des Plugins), aber Position-Manager, Router und QuoterV2 von Algebra 1.x
(ohne Deployer; der Quoter nimmt `(tokenIn, tokenOut, amountIn, limitSqrtPrice)` und nennt den Preis danach), ein Pool
je Paar (`poolByPair`). `DexInfo.walletRewards`: Die NEST gehören der Wallet, nicht der Position. `NestRewards` fragt
`/api/blaze/claim/claim-data?publicAddress=` (CORS `*`, 2 min gemerkt; HTTP 400 heißt „nichts abzuholen“) und zieht
`claimed(user)` am `GaugeRewarder` (`0xfF01…22eA`) ab. Die Antwort ist ein laufender Gesamtbetrag mit einer
EIP-712-Unterschrift (Domain „GaugeRewarder“, Version 1, `Claim(address user,uint256 totalAmount,uint256 deadline)`,
eine Stunde gültig); ohne `identifier` geht sie an `claim(uint256,uint256,bytes)` (die Form mit `bytes32` lehnt der
Vertrag mit einer Null dann ab). Der Rebalancer holt die NEST im ersten Schritt (`claimNest`, bei Rebalance, Compound,
Auflösen und Abholen; scheitert es, geht der Ablauf ohne weiter) und tauscht sie wie andere Rewards (`swapReward`).
Nach Mint, Erhöhen, Verringern und Abholen meldet er den Hash an `/api/listener/api/transaction-notification/`
(`notifyNest`, wie die Seite von Nest; ohne Fehler bei keiner Antwort). Der Trader meldet eine neue Position ebenso.

Alandale (ab 1.40.0, DEX `alandale`, `ALANDALE_ADAPTER` in `src/dex-adapter.ts`) ist wie Nest gebaut (Algebra-1.x-
Position-Manager und Router auf Pools von Algebra Integral), hat aber keinen Quoter an der Chain (`quoteWithCode`).
`src/nest.ts` kennt dafür je DEX einen `RewardServer` (`rewardServer(dex)`: Seite, Rewarder, URL der Abfrage, Parser,
ob Meldungen erwartet werden, ob der Server CORS erlaubt). Alandale: `GET app.alandale.xyz/api/claim?address=` gibt
`{totalAmount, deadline, signature}` oder `null` (`parseAlandaleClaim`), Rewarder `0x8A76…799D`, keine Meldungen, kein
CORS. Ohne CORS legt der Rebalancer in der Web-App (`RebalancerOptions.inBrowser`, von der Engine zusammen mit
`fablesDirect` false gesetzt) keine `NestRewards` an: Rebalance und Compound laufen ohne LUTE, die Karte nennt den Grund.

Uniswap-V4-Pools mit Hook (ab 1.66.3): Die Rechte stehen in den niedrigsten 14 Bits der Hook-Adresse. `hookProblem` (vorhandene
Positionen): keine „returns delta“-Rechte beim Ein- und Auszahlen; `hookLeavesLiquidityAlone` (neue): gar keine Rechte dort.
`UniswapV4.hookFee(key)` misst mit dem Quoter in beiden Richtungen, was ein Tausch gegen den Preis des Pools verliert, und
liest den Teil der Positionen (`HookFee`: `lpPips`, `hookPips`, `totalPips`); `quote` wirft über `MAX_HOOK_SWAP_COST_PIPS` (3 %) einen
`HookCostError`. Liste: `NODE_USE_ENV_PROXY=1 npx tsx scripts/hook-pools.ts <cache-ordner> [seiten]` schreibt
`src/hook-pool-data.ts` aus den Seiten von GeckoTerminal und den Verträgen (ab 10.000 $, nur Pools, deren Einzahler etwas bekommen).
Die Zahlen bringt DexScreener über `RwaMarket`, das die Hooks danach neu fragt (`withHookNow`: eine Gebühr kann sich stündlich ändern).
Anzeige: `src/app/hook-fee-ui.ts` (Kasten und Streifen, auch für Transfergebühren). Tests: `test/uniswap-v4.test.ts`,
`test/pool-sources.test.ts`, App-Test (gAIX) und `npm run e2e:hook-fork` (Kopie der Robinhood Chain, Port 8558: Rebalance in gAIX/USDG mit
dem echten Hook; nähme der Hook 5 % mehr, tauscht der Bot dort nicht); das Anlegen prüft `npm run fork:anlegen` mit `FORK_CHAIN=4663`. Zählung vom 23.12.2026: `notes/hooks/README.md`.

Uniswap V4 (`src/uniswap-v4.ts`) ist anders gebaut: ein PoolManager für alle Pools (Pool = Schlüssel aus Token,
Gebühr, Tick-Spacing und Hook, die Id ist dessen Hash), Positionen im PositionManager, der `modifyLiquidities` mit
einer Liste von Aktionen nimmt (DECREASE, MINT, INCREASE, SETTLE, TAKE, CLOSE_CURRENCY, WRAP, UNWRAP, SWEEP), Lesen
über StateView statt `slot0()`/`positions()`, Tausch über den UniversalRouter (`V4_SWAP`), Token über Permit2. Das
Modul rechnet die Liquidität mit denselben Ganzzahl-Formeln wie die Verträge (TickMath, LiquidityAmounts) und baut
alle Aufrufe; der Rebalancer hat für V4 eigene Zweige (Abziehen, Einsammeln mit DECREASE 0, Einzahlen über
Liquidität statt Beträge, Freigaben über Permit2; ab 1.42.0 als Signatur in der Transaktion: `signPermit`,
`permit2TypedData`, Befehl `PERMIT2_PERMIT` vor dem Tausch (`swapData` mit `permit`), `withPositionManagerPermits`
für `multicall(permit…, modifyLiquidities)`; eine Wallet mit Code bekommt weiter `Permit2.approve`). Natives ETH läuft im Wallet als WETH, damit jeder Fluss eine
ERC-20-Überweisung im Beleg ist (Reste und Erträge exakt wie bei V3). `dexAdapter()` wirft bei einem unbekannten DEX,
statt still auf Aero zu fallen. Der V4-Quoter nennt keinen Preis nach dem Tausch: `UniswapV4.quote` bestimmt ihn aus
dem Grenzpreis einer zweiten Quote für 0,1 % mehr (stimmt auch, wenn der Tausch Ticks kreuzt), und die Gebühr eines
Tauschs enthält die Protokollgebühr von Uniswap, wo sie eingeschaltet ist (`swapFeePips`).

RPC der App: `PostRpcProvider` (`src/app/platform.ts`) sammelt einfache `eth_call` (nur `to`/`data`, Block
`latest`, kein `from`, `value`, `gas` oder State-Override) einige Microtasks lang (kein Timer, Hintergrundseiten
laufen verspätet; Wartezeiten des Bots laufen ab 1.11.1 über `sleep` aus `src/timers.ts`, das in der App den Timer
des Handys nimmt, `NativeBridge.timer`, und `CycleWatch.java` hält das Handy wach, solange ein Lauf vorankommt) und schickt bis zu 50 davon als ein `Multicall3.aggregate3` (`src/multicall.ts`). Ein Revert mit
Daten wird wie die Antwort der Node zum `CALL_EXCEPTION`; ein Revert ohne Daten (könnte Gas im Bündel gewesen sein)
und eine abgelehnte Bündelung gehen einzeln noch einmal; keine Antwort des Netzes lehnt alle Aufrufe des Bündels mit
diesem Fehler ab; antwortet Multicall3 nicht (leere Antwort), fragt der Provider auf der Chain nur noch einzeln. Im
Vertrag ist `msg.sender` dann Multicall3: Aufrufe, die davon abhängen (Quotes, Simulationen), haben ein `from` und
gehen einzeln. Der Rechner-Bot nutzt den `JsonRpcProvider` von ethers, der Anfragen selbst als JSON-RPC-Liste bündelt.
Damit Bündel entstehen, stellen Preise (`src/prices.ts`), Wallet, Rebalancer (Lesen der Position, Ansicht) und
Positionssuche ihre Aufrufe parallel.

Compound nach Gas (ab 1.57.0): `src/compound-timing.ts` (`compoundTarget` = √(2 · Gas · Wert), `hoursToTarget`,
`COMPOUND_AUTO_MIN_HOURS` 4). `Config.compoundAuto` (Rechner-Bot `AUTO_COMPOUND_STUNDEN=auto`, App `SlotSettings.compoundAuto`,
Patch `compoundHours: 'auto'`, `newSlot` an, `AppSettings.compoundAutoDefault`: Positionen mit dem alten Standard 24 h
einmal umgestellt). `Rebalancer.compoundDue`: mit `compoundAuto` alle 5 min ein Blick (`COMPOUND_AUTO_LOOK_MS`),
frühestens 4 h nach dem letzten Compound/Rebalance, fällig ab max(Ziel, 2 × Gas); `compoundWorth` zählt Reste und
behaltene Rewards (`rewardCarry`) mit; ohne Preise der Plan aus `compoundHours`. `BotStatus.compound.auto/targetUsd/
earnedUsd/next` für die Karte (`compoundRow`). Der Pool-Wechsler übernimmt die Einstellung. e2e-Szenario **Y**.

Wenig Gas (ab 1.57.0): `Chain.send` liest das Guthaben des Gas-Coins mit (am `readTag`). Deckt es Gaslimit ×
Gebühren-Obergrenze (2 × Grundpreis + Tip) + `value` nicht, senkt `fitFeeCap` die Obergrenze auf das, was es deckt,
solange sie mindestens `minFeeCap` (1,25 × Grundpreis + Tip) bleibt; sonst wirft `send` vor dem Signieren einen
`GasShortError` (`have`, `want`). Schlägt schon die Schätzung fehl, weil die Node sie auf Guthaben / Obergrenze
begrenzt, fragt `estimateWithLittleGas` mit `minFeeCap` und zuletzt ohne Gebühren: klappt nur das, fehlt Gas, sonst
ist es ein echter Revert. Eine Ablehnung der Node („insufficient funds for gas * price + value: … have … want …“)
wird über `gasShortOf` ebenfalls zum `GasShortError`; `sendAndWait` (`src/app/tx.ts`) senkt die Obergrenze genauso.
Im Rebalancer zählt `GasShortError` nicht als Fehler (`onGasShort`): Der Reward-Tausch wird ausgelassen
(`keepReward`, `BotState.rewardCarry`), sonst Gas aus dem Budget gekauft, sonst wartet der Vorgang
(`RebalanceState.gasShort`, `retryAt` + 5 min, eine Meldung). Vorbeugend prüft `checkGasForRest` einmal je
Rebalance, sobald das Budget im Wallet ist (Schritt `swapReward` bzw. `swap`), ob das Guthaben `GAS_REST_TXS` (9)
Transaktionen zur doppelten Gebühr deckt; die Gebühr einer Transaktion ist der gleitende Mittelwert der Belege
(`BotState.txFeeWei`, aus `recordGas`, vorher 400.000 Gas zum Grundpreis). `planGasTopUp` kauft Gas für
`GAS_TOP_UP_TXS` (30) Transaktionen, höchstens 3 % des Budgets und 25 $: WETH des Paars wird umgewandelt
(`gasUnwrap`), sonst der Token mit dem größeren Anteil im Pool des DEX gegen das WETH der Chain getauscht
(`gasSwap`, `gasRoute`, ein Pool mit weniger als 90 % des erwarteten Ertrags gilt als zu dünn) und umgewandelt.
WETH9 meldet beim Umwandeln kein Transfer-Event: gebucht wird der gesendete Betrag. Das Gas verlässt die Position
(`recordPayout`), was es kostet, bucht `recordGas`. `RebalanceState.gasTopUp` speichert den Stand vor jeder
Transaktion. Der Reward-Tausch läuft nur, wenn der Reward mindestens `REWARD_SWAP_GAS_FACTOR` (3) × das Gas von
Freigabe und Tausch wert ist (`rewardWorthSwapping`); behaltene Rewards zählen im Wert der Position und in
`walletTokens` (wie das Budget eines offenen Vorgangs), damit andere Bots sie nicht ausgeben. Der Gas-Wächter darf
auf einer Chain handeln, deren offene Vorgänge alle auf Gas warten (`Engine.chainWaitsForGas`). e2e-Szenarien **Q**
(ETH nach dem Abziehen gekürzt: USDC → WETH9 an der Adresse von Base, umgewandelt; ohne ETH: wartet, eine Meldung,
läuft nach „Jetzt weiter“) und **K** (teures Gas: AERO behalten, beim nächsten Rebalance mitgetauscht).

Sparplan auf alles, was handelt (ab 1.67.0): `src/buyable.ts` (rein) macht aus Katalog, Aktien, Funden (`StockMarket`) und Token-Liste die Auswahl
einer Chain (`buyableTokens`, `searchBuyable`), nennt die Orte eines Eintrags (`placesOf`) und den für einen neuen Plan (`planPlace`).
`src/app/buy-choice-ui.ts`: Suche im Formular (`buySearch`; nicht `openPicker`, das schlösse den Dialog), Kostenkasten (`buyCostBox`) und Hinweise
(`assetNotes`). Die Zahlen kommen aus `BotRunner.probeBuy`: `SwapRequest.probe` rechnet einen Tausch ohne Blick auf das Guthaben,
`SolanaBotWallet.probe` dasselbe auf Solana. `BotPreset.buy` öffnet das Formular mit einem Token (`savingsPlan` in `ui.ts`). `stepDca` lässt
automatische Käufe ohne Kurs oder mit unpassendem Kurs (`PRICE_DOUBT_PERCENT`) aus, ohne den Termin zu verlieren (`retryAt`).
Wege im Trader: `marketKeys` holt die V4-Pools eines Paars, die der Markt kennt (`MarketPrices.poolsOf`, DexScreener, 10 min gemerkt; Schlüssel vom
PositionManager oder über `v4KeyLookup`), `marketBetween` die Token zwischen zwei Pools, ohne Antwort des Markts die größten der Token-Liste; `SwapPlan.hook`
nennt die Kosten eines Hooks. `PriceOracle` fragt auf X Layer auch die Pools gegen xBTC, xETH und wSPYx (`HUBS`). Nachmessen, was kaufbar ist:
`notes/aktien-etf/kaufbar.ts`; auf einer Kopie der Robinhood Chain wirklich kaufen: `FORK_CHAIN=4663 FORK_DEAL=1 FORK_SWAPS=1 npm run fork:anlegen`.

Sparplan, Kurs-Order und Gas-Wächter auf Solana (ab 1.61.0): Der Ausführer (`bot-runner.ts`) rechnet mit denselben Regeln; bei
`chainId === SOLANA_RELAY_ID` kommen Token, Kurs, freies Guthaben, Tausch und Bestätigung aus `SolanaBotWallet`
(`src/app/solana-bot.ts`, über `SolanaView.botWallet`). `botSwap` gibt für beide Welten einen `BotSwap` (Zeilen und
`run`). `SolanaTrader.swap` meldet über `onSigned` Signatur, letzten gültigen Block und Beträge, `act` speichert sie in
`BotInFlight.solana`, `settleSolana` fragt nach einem Neustart den Status, sonst `getTransaction` (`SolanaRpc.landed`).
`SolanaPositions.reserved(mint)` und `working()` halten das Geld der Positionen heraus. `TokenMeta.multiplier` ist der
Faktor der xStocks (`shownAmount`, `rawAmount`). Fehler ohne Antwort (Knoten, Jupiter mit 429) sind `BotNoAnswer`, zu
wenig SOL ist `BotSkip` (`solanaStep`). Mints stehen in den Einstellungen so, wie sie sind (base58 unterscheidet Groß
und Klein), nur die Schlüssel von `labels` sind klein geschrieben. Tests: `test/solana-orders.test.ts`, im App-Test eine
Gewinnmitnahme SOL → USDC.

Nodes, die hinterherhängen (ab 1.54.0): Öffentliche RPCs verteilen Anfragen auf mehrere Nodes, die von Ink ging in
25 Anfragen einmal einen Block zurück. `RpcOptions.ownTxBlock` (Wallet, Browser, Engine: `SendLock.readTag`, der
Block der letzten eigenen Transaktion für 60 s) schaltet drei Dinge ein: Ein Bündel fragt Multicall3
`getBlockNumber()` mit und geht neu, solange die Antwort vor diesem Block liegt (aus auf Arbitrum und der Robinhood
Chain, dort ist `block.number` im Vertrag der Block von Ethereum; eine Antwort mehr als 1.000 Blöcke zurück schaltet
es ebenso ab). Eine Simulation oder Schätzung mit `from` am neuesten Block, die scheitert, wird am Block der eigenen
Transaktion geprüft (`afterOwnTx`): scheitert sie dort auch, ist es ein echter Revert, sonst fragt der Provider neu
(höchstens 6-mal, Pausen 1, 2, … 6 s), die Antwort einer Node von vorher wird nie genommen. Lesen an diesem oder
einem neueren Block wartet, solange eine Node „header not found“ meldet (`untilNodeKnows`). `revertMeaning`
(`src/chain.ts`) übersetzt bekannte Reverts (ERC-20, Permit2, Router, Position-Manager) in Worte. Test:
`test/lagging-node.test.ts`; `FORK_LAG=1 npm run fork:anlegen` schaltet einen Proxy vor den Fork, der ein Drittel der
Antworten vom Block davor gibt (mit dem Code von 1.53.0: „execution reverted: STF“ beim Tausch nach der Freigabe).

Enge Ranges (ab 1.54.0): `rangeFromPercent` (`src/math.ts`) hält den Preis mindestens `RANGE_EDGE_SHARE` (0,2) eines
Schritts von den Grenzen fern, sonst legt es die Schritte um die Mitte der gewünschten Grenzen bzw. zwei Schritte um
den Preis; `gridRangeNote` nennt die Abweichung von der gewünschten Breite. Der Rebalancer legt vor dem Anlegen
neu (`driftedToEdge`, `RebalanceState.recentres`, `MAX_RECENTRES` 2), wenn der Preis näher als ein Fünftel eines
Schritts (oder ein Zehntel der Range) an einer Grenze liegt. `CreatePlan.rangePercent` geht an den Dialog „Neue
Position“ (`wantedRange` in `ui.ts`). e2e-Szenario N (`e2e/lokaler-test.ts`).

Range-Optimierer (ab 1.55.0): `src/range-economics.ts` (`netRange`: APR × Zeit in der Range − LVR − Rebalances ×
(halber Tausch + Gas); `lvrPerVariance`, `rebalancesPerYear`, `earningApr`, `rebalanceCosts`, `bestNetRange`),
`src/app/pair-volatility.ts` (`PairVolatility`: Stundenkerzen von Hyperliquid, je Coin 1 h gemerkt, geteilt über
`Engine.pairVolatility()`). `Config.autoRange` (`RangeSetting` `{ art: 'auto' }`, `RANGE_BREITE_PROZENT=auto`): der
Rebalancer wählt im Schritt swap (`chooseAutoPercent`, `RebalanceState.autoPercent`, 0 = keine Wahl) aus
`AUTO_RANGE_WIDTHS` mit `RebalancerOptions.volatility`. Tests: `test/range-economics.test.ts` (Formel gegen eine
Simulation), e2e-Szenario O.

Pool-Wechsler (ab 1.56.0): `src/pool-switch.ts` (rein: `switchCandidate` über `betterPool` mit `minPoints`,
`switchEconomics` Mehrertrag eines Monats gegen Gas `SWITCH_GAS` und halben Tausch, `switchHeld` 24 Stunden,
`moveAmounts`), `SwitchBot`/`PoolMove` in `src/bots.ts`, `stepSwitch`/`continueMove`/`createMoved`/`retarget` in
`src/app/bot-runner.ts`. Das Auflösen merkt sich, was es ins Wallet brachte (`BotState.exited.paid`, in der Engine
`EndedPosition.paid` unter „Beendete Positionen“); der Wechsler nimmt davon höchstens, was das Wallet hält
(`moveAmounts`), legt über `Trader.poolInfo`/`planCreate`/`create` an und übernimmt die Position mit
`Engine.addPosition` und `updatePosition`. Während des Umzugs reserviert `traderReserved` die Token. Tests:
`test/pool-switch.test.ts`, drei Abläufe in `test/bot-runner.test.ts`, e2e-Szenario X (Auszahlung = Änderung des
Wallets), im App-Test ein echter Umzug Aero CL100 → CL50 auf der lokalen Chain (`ContractSettings.switchHoldSeconds`
statt eines Tages).

Über Chains (ab 1.57.0, `SwitchBot.crossChain`): `chooseSwitch` nimmt `betterPoolElsewhere` (mit `minPoints` und den
Chains aus `knownChainIds`) nur, wenn es den besten Pool der eigenen Chain um die Hälfte und `CROSS_MIN_POINTS`
übertrifft; `moveTokenPairs` ordnet die Token über `sameAssetOf` zu. `crossRoute` liest vor dem Auflösen den neuen Pool
(`Trader.poolInfo`), prüft das Gas dort und holt für beide Token ein Angebot ohne Guthaben (`BotBridge.relay.quote`);
dessen Gebühren gehen als `bridgeUsd` in `switchEconomics`. Der Umzug bekommt die Phase `bridge` (`PoolMove.bridges`,
`MoveBridge`, `back` = alter Pool): `sendMoveBridge` schickt je Durchlauf einen Token über `Bridge.prepare`/`execute`
und speichert vorher `sending` mit den Guthaben davor; `settleMoveSend` entscheidet nach einem Neustart am Guthaben der
alten Chain, `followMoveBridge` an dem der neuen (höchstens, was Relay nannte) oder an Relays Status (`refund`).
Tests: zwei in `test/pool-switch.test.ts`, drei Abläufe in `test/bot-runner.test.ts` (Umzug nach Arbitrum, Rückfall in
den alten Pool, verlorene Antwort und Erstattung).

Ein weiterer V3-artiger DEX braucht einen Eintrag in beiden Dateien, eine Prüfung der Signaturen in
`e2e/abi-snapshot.ts` und einen lokalen Test wie `e2e/uniswap-test.ts`.

Die Oberfläche (`src/app/ui.ts`) baut die Seite des Reiters neu auf, wenn sich ändert, was sie zeigt (`pageSignature`;
„Finden“ ohne Positionen, Protokoll und Uhr, sonst baute er seine vielen Karten nach jeder Abfrage neu).
`src/app/page-memory.ts` (ab 1.16.1) hält dabei fest, was nur auf der Seite steht: seitlich geschobene Leisten,
gescrollte Kästen und aufgeklappte Abschnitte je Ansicht. Liegt ein Finger auf dem Bildschirm, läuft die Seite noch
nach oder ist Text markiert, wartet ein Neuaufbau, den niemand angetippt hat (Daten aus dem Hintergrund, die Uhr);
die Antwort auf einen Tipp kommt sofort.

Wallet und App-Sperre: `src/app/wallet-home.ts` liest Guthaben und baut Überweisungen (Prüfungen, Gas, Signieren
unter der Nonce-Sperre der Chain); `src/app/trader.ts` tauscht (bester direkter Pool aller DEXe) und legt Positionen
aus dem Pool-Finder an (Verhältnis-Tausch wie beim Rebalance, Mint mit Mindestmengen, Staken), beides unter derselben
Sperre; `src/app/wallet-history.ts` hält die letzten Transaktionen der Wallet; `src/app/logos.ts` zeigt die Logos aus
`src/app/logo-data.ts`. Die Datei erzeugt `scripts/logos.mjs` aus dem npm-Paket `@web3icons/core` und einigen Logos
von github.com/trustwallet/assets (beide MIT), als data:-URLs; fehlende Logos fragt die Oberfläche als
`/logo?src=…` an, `Logos.java` holt sie nur von festen Logo-Seiten und speichert sie im Cache der App.
`src/app/aggregator.ts` (KyberSwap: Route, Build, Prüfung der Router-Daten), `src/app/relay.ts` und
`src/app/bridge.ts` / `bridge-ui.ts` (Relay: Chains, Token, Angebot mit Prüfung, Senden, Status) erreichen ihre APIs
über `Http.request` (nur die Hosts der Liste dort). `RelayClient.rawQuote` fragt mit Schlüssel `/quote/v3` (flache
Schritte, Gebühren `execution`/`platform`/`app`, `originGas`, `requestId` oben; `stepItems`, `parseFeesV3`), ohne
`/quote/v2`; lehnt Relay den Schlüssel ab (401/403), folgt dieselbe Anfrage ohne ihn an `/quote/v2`, und `keyProblem`
steht im Reiter „Bridge“. `checkKey` prüft einen Schlüssel mit leerer Anfrage: Relay sieht ihn sich vor der Anfrage an
(401 unbekannt, 403 eingeschränkt, 400 gut; gemessen am 22.12.2026 ohne und mit falschem Schlüssel, die Antworten mit
gültigem Schlüssel nur aus Relays Doku nachgebaut: `test/helpers/relay-v3.ts`). `cleanRelayKey` (`settings.ts`) erkennt
Kennungen und die gekürzte Anzeige; `src/app/tx.ts` sendet eine Transaktion und wartet auf die Quittung.
`AppLock.java` zeigt den Sperrbildschirm und fragt per `BiometricPrompt`
(Fingerabdruck, Gesicht oder PIN; Android 8 und 9: PIN-Bildschirm des Systems).

Bots (ab 1.15.0): `src/bots.ts` enthält nur Regeln ohne Netz (Typen und Prüfung der Einstellungen, Limits je Aktion
und Tag, Zeitplan, Rücksetzer-Faktor, Auslösen der Kurs-Orders, Schritt des Zins-Optimierers, Auswahl der
Merkl-Rewards, Texte), `src/merkl.ts` die Merkl-API (`/v4/users/{Adresse}/rewards`) und den Distributor (`claim`,
`getMerkleRoot`, `claimed`). `src/app/bot-runner.ts` (`BotRunner`) führt die Bots aus: nach jedem Durchlauf der
Positionen (drittes Argument von `CycleDriver`), Tausche über `Trader.prepareSwap`/`swap`, Vaults über `VaultTrader`,
das Abholen über `sendAndWait` unter der Nonce-Sperre der Chain; Kurs-Orders lesen Kurse, die höchstens 5 Sekunden alt
sind (`PriceOracle.usd(address, maxAgeMs)`). `src/app/bots-ui.ts` ist der Reiter (CSS-Klassen mit dem Präfix
`bots-`). Tests: `test/bots.test.ts`, `test/merkl.test.ts` (eine echte Antwort von Merkl als Fixture) und
`test/bot-runner.test.ts` (der Ausführer mit nachgebauter Engine, Wallet und Trader). Der App-Test spielt Sparplan,
Kurs-Orders, Zins-Optimierer, Ernte-Bot und Not-Aus gegen die lokale Chain durch, mit einem nachgebauten
Merkl-Distributor (`MockMerklDistributor` in `e2e/Mocks.sol`, dieselbe Prüfung des Beweises wie das Original).

Rewards bei Merkl (ab 1.59.0): `src/app/merkl-rewards.ts` (`MerklRewardsBook`) liest die offenen Rewards aller Chains
in einer Anfrage, zählt mit `openMerklRewards` am Distributor nach (Merkls API hinkt nach einem Abholen nach), merkt
sie sich (`merklOffen`) und holt sie ab (`prepare` prüft und simuliert, `claim` sendet). `src/app/merkl-ui.ts` ist die
Karte der Übersicht, der Tausch danach läuft über die `ZapQueue`. `claimedTokens` in `src/merkl.ts` liest aus den
Transfers der Transaktion, was ankam (Hüllen von Merkl verbrennen sich beim Abholen und zahlen den echten Token);
Ernte-Bot und Karte teilen sich diese Prüfungen. Tests: `test/merkl-rewards.test.ts`, `test/pool-finder.test.ts`, der
App-Test („Rewards bei Merkl“) und **`npm run fork:merkl`** (`FORK_CHAIN`, Standard Base): der echte Distributor auf
einer Kopie der Chain mit Wallets, die gerade Rewards offen haben.
Ab 1.16.0 spielt er auch Kauf-Limit, Stop-Loss, Trailing-Stop (Kurs per Tausch im lokalen Pool bewegt), Gas-Wächter
und den Positions-Schutz (erst Testmodus, dann Auflösen) durch. Auflösen ist im Rebalancer der Ablauf `kind: 'exit'`
(`src/state.ts`), der Schutz `GuardBot` in `src/bots.ts`; e2e-Szenario X in `e2e/lokaler-test.ts`.

Einzahlung bei Relay auf einem Fork (nach 1.63.0): **`npm run fork:relay`** (`e2e/fork-relay.ts`, `FORK_CHAIN=8453` oder
`42161`): echte Angebote von api.relay.link für USDC und WETH auf die andere Chain, Freigabe und Einzahlung der App auf dem
Fork; es geht genau der Betrag ab. Die Ankunft auf der anderen Chain ist Relays Teil und auf einem Fork nicht zu sehen.

Tausch über KyberSwap und Velora auf einem Fork (ab 1.62.0): **`npm run fork:aggregator`** (`e2e/fork-aggregator.ts`,
`FORK_CHAIN` 8453 oder 42161, `FORK_AGGREGATORS`): echte Angebote, von der App geprüft und ausgeführt (ETH → USDC →
cbBTC/WBTC → ETH). Velora nimmt gern Marktmacher, deren Preise nur für den nächsten Block gelten; auf einem Fork lehnen
sie ab, deshalb fragt der Test dort nur nach Pools (auf der echten Chain simuliert geht auch dieser Weg).

Verdienst, Sicherung, Freigaben, Tabelle, Bericht (ab 1.64.0): `src/earnings.ts` rechnet aus jedem Blick auf eine
Position (offene Gebühren, Rewards, Mengen), was dazukam; ein Rückgang der offenen Beträge gilt als abgeholt. Kein
Schritt des Bots muss etwas buchen, das gilt für jeden DEX und Solana (`Stats.earn`, Anzeige `src/app/result-ui.ts`).
`src/app/tools-ui.ts` (`ToolsView`) hat die Dialoge, dahinter `backup.ts` (Datei wie der Tresor der Web-App
verschlüsselt, `restoreBackup` lässt offene Vorgänge weg), `approvals.ts` (`scanApprovals`: `isDefinite` trennt „kein
solcher Vertrag“ von „keine Antwort“), `ledger.ts` (Kassenbuch: Warteschlange `kassenbuch-offen`, je Monat ein
Eintrag), `daily-report.ts`, `heartbeat.ts`. `src/private-rpc.ts` nennt die privaten RPCs; `platform.saveFile` und
`openFile` öffnen auf Android den Dateidialog (`Documents.java`).

Tausch beim Rebalance über einen Aggregator (ab 1.64.0): `pairRoute` in `src/rebalancer.ts` fragt den eigenen Quoter und
alle `aggregators` zugleich, `routeWorthIt` entscheidet, `swapPairWith` sendet; `RebalanceState.routeTried` sorgt für
genau einen Versuch je Tausch, danach gilt der eigene Pool. Szenario W in `e2e/lokaler-test.ts`. Was ein Tausch gegen
den Kurs davor kostete, merkt sich `BotState.swapShare` (Solana: `SolanaSlot.swapShare`) als laufendes Mittel;
`swapCostOf` in `src/range-economics.ts` rechnet damit.

HLP (ab 1.64.0): `vaultTransferAction`, `parseVaultEquities`, `parseVaultRecord` in `src/hypercore.ts`, Karte `hlpCard`
in `src/app/hypercore-ui.ts`. **`npm run check:hyperliquid`** (`e2e/hyperliquid-live.ts`) schickt jede Aktion, die die App
signieren kann, mit einem Wegwerf-Schlüssel ohne Konto an die echte Börse (sie nennt in der Absage die Adresse, die sie aus
der Signatur liest) und liest Konten, die gerade handeln, mit den Lesern der App. Die Rendite kommt aus `pnlHistory` und `accountValueHistory` (Gewinn je Schritt durch den
mittleren Wert), nicht aus Hyperliquids Feld `apr`.

Gewinn/Verlust je Position (ab 1.63.0): Die Aufzeichnung (`Stats` im gespeicherten Zustand) rechnet `src/pnl.ts` aus:
`positionResult` mit dem Wert von jetzt oder dem letzten bekannten (`asOf`), `joinStats` hängt zwei Aufzeichnungen
aneinander, `resultTotal` bildet die Summe. `SlotStatus.result` gibt es damit schon, bevor der Bot einer Position geladen
ist (`Engine.savedStats`). Welche Position eine beendete fortführt, entscheidet `succeeds` in `src/app/engine.ts`
(`continueRecords` nach jedem Durchlauf; der Pool-Wechsler setzt `SlotSettings.follows`). Solana: `record`, `result`,
`continueRecords` in `src/app/solana-positions.ts`; Geld hinein oder heraus merkt sich `flowFrom`, SOL für Gebühren und
Mieten `costs`. Anzeige: `src/app/result-ui.ts`. Tests: `test/pnl.test.ts`, `test/position-record.test.ts`,
`test/solana-pnl.test.ts`, App-Test (Neustart ohne Netz, Position außerhalb der App neu aufgestellt).

Erhöhen, Verringern, Abholen (ab 1.19.0): `Rebalancer.requestIncrease`/`requestDecrease`/`requestClaim`/
`cancelRequest` (über die gleichnamigen Methoden der Engine). Erhöhen ist ein Compound mit `added0/added1`
(`beginCompound(…, { added })`), Verringern der Ablauf `kind: 'decrease'` (unstake → withdraw mit `share` → collect →
swapReward → swap wie beim Auflösen → stake), Abholen `kind: 'claim'` mit dem neuen Schritt `claim` (`stepClaim`).
Inhalt der Mindest-Stakezeit: `waitsForStakeTime`. Gewinn/Verlust bucht Einzahlungen als negative und Auszahlungen als
positive `payout` (`recordPoolPayout`). Mit `zapTo` speichert der Bot die Auszahlung (`BotState.payout`), die Engine
reicht sie über `onPayout` an die App, und `src/app/zap.ts` (`ZapQueue`, Speicher `zapQueue`) tauscht sie über den
Trader. Tests: `test/zap.test.ts`, e2e-Szenario P in `e2e/lokaler-test.ts` (Aero gestakt und ungestakt), U5 in
`e2e/uniswap-test.ts` (auch PancakeSwap und SushiSwap) und V7 in `e2e/uniswap-v4-test.ts`.

ETF-Reiter (ab 1.16.0): `src/rwa.ts` (Typen, Gruppen, Emittenten, Suche und Sortierung, Zuordnung über die Adresse
`rwaTokenAt`, Abfragen bei GeckoTerminal `rwaLiveUrls`/`parseRwaLive`), `src/rwa-data.ts` (Katalog `RWA_TOKENS` und
seit 1.20.0 `RWA_POOLS`, erzeugt mit `NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs <cache-ordner>` aus
CoinGecko (Kategorien und die ganze Liste), der Fabrik von Robinhood, DexScreener (Liquidität, alle Paare je Token,
Solana), den von Hand eingetragenen Token in `scripts/weitere-token.mjs` und den Verträgen: `scripts/rwa-pools.ts` prüft jeden Pool gegen die Factory der DEXe der App bzw. über
`poolKeys` des V4-PositionManagers und `hookLeavesLiquidityAlone`, dazu misst es mit `hookFee`, was ein Hook nimmt (`RwaPool.hook`); die Körbe der Index-Token liest
`scripts/rwa-koerbe.mjs` (`totalAssets()` der Reserve-Folios, `getComponents()` der Sets von Index Coop; allein: `NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-koerbe.mjs`, eine Minute) und nimmt sie nur, wenn die Teile
zusammen so viel wert sind, wie der Token kostet. CoinGecko braucht Pausen und drosselt stark, ein Lauf ohne Cache dauerte
am 17.12.2026 gut eine Stunde), `src/app/rwa-market.ts` (Live-Daten: erst DexScreener für `RWA_POOLS`
(`dexscreenerPools`, `dexscreenerPoolUrls`, `parseDexscreenerPools` in `src/pool-sources.ts`, Quelle `dexscreener`,
APR aus Volumen × Gebühr / TVL; Aero und up. kommen mit ihren Rewards aus der Quelle „Chain“), dann GeckoTerminal,
gedrosselt, 1 h gespeichert; seine Pools gehen über `topPools()` in den Pool-Finder) und `src/app/rwa-ui.ts`
(`EtfView`; die Pools mit Ertrag kommen über `PoolFinder.poolsWith` und `earningPools` in `src/pools.ts`; „Pools nach APR“ aus
`src/etf-pools.ts`). Ab 1.66.3 dazu `RWA_SOLANA_POOLS` (`scripts/solana-pools.ts`: Pools der Token auf Orca, Raydium und Meteora,
`transferBps` = Transfergebühr je Seite) und `HOOK_POOLS` (`src/hook-pool-data.ts`, unten). Tests: `test/etf-pools.test.ts`,
`test/rwa.test.ts` mit echten Antworten von GeckoTerminal (`test/fixtures/gecko-rwa-tokens.json`) und DexScreener
(`test/fixtures/dexscreener-pairs.json`).

Aktien im selben Reiter (ab 1.66.0): `src/stock-tokens.ts` (`stockTokens`: ein Eintrag je Emittent und Firma, aus der
Token-Liste und `src/solana-list-data.ts`; `stockTokenAt`, `solanaStock`, `stockName`), `src/app/stock-market.ts`
(`StockMarket`: Live-Daten von DexScreener, Jupiter und für X Layer GeckoTerminal, einmal am Tag die Frage nach ersten Pools der
Fonds ohne Pool (`askQuiet`) und die Suche nach neuen Token
von Coinbase), `src/screener.ts` (welcher Pool zählt: `poolSide`, `bestPools`; `tokens/v1` nennt je Token nur einen Pool,
oft nicht den besten: zweifelhafte und solche mit weniger als der Hälfte der bekannten Liquidität fragt die App mit
`token-pairs/v1` einzeln nach; `withReserves` liest auf Base, was die Pools wirklich halten; `appDex` und
`DIRECT_ONLY_CHAINS`: wo die App selbst tauscht) und `src/coinbase-tokens.ts` (Adresse aus Coinbases Vertrag und der
laufenden Nummer, `newestCoinbaseNumber` liest die höchste an der Chain). Dieselben Regeln gelten in den Skripten
(`scripts/dexscreener.mjs`, `scripts/coinbase-tokens.mjs`, `scripts/robinhood-tokens.mjs`). Nur neue Token von Coinbase und
Robinhood nachtragen, ohne CoinGecko (Minuten statt einer Stunde; die Token-Liste liest dabei auch die Liquidität neu):
`NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs --nur-neue <cache-ordner>`, danach dasselbe mit
`scripts/rwa-katalog.mjs`; dabei `COINBASE_LAST_NUMBER` erhöhen. Die Liste für Solana schreibt
`NODE_USE_ENV_PROXY=1 node scripts/solana-liste.mjs <cache-ordner>`. Tests: `test/stock-tokens.test.ts`,
`test/stock-market.test.ts`, `test/screener.test.ts`, `test/coinbase-tokens.test.ts`, Block „Aktien“ im App-Test.

Token-Liste des Swaps (ab 1.17.0): `src/token-list.ts` (`listedTokens`, `listedToken`, `searchListed`) und
`src/token-list-data.ts`, erzeugt mit `NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs <cache-ordner>` aus CoinGecko
(Coins, Kategorien, Adressen, Logos), DexScreener (Liquidität, `scripts/dexscreener.mjs`, etwa 300 Abfragen in der
Minute) und den Verträgen (Nachkommastellen über Multicall3, wo die Umgebung ein RPC hat; sonst liest die App sie).
Token der letzten Liste, die CoinGecko nicht mehr nennt, bleiben, solange ihre Pools tief genug sind. Der Weg über einen
Zwischen-Token ist `bestTwoStep` im Trader (`SwapPlan.next`).

Der Browser der App (`BrowserPane.java`) ist eine zweite WebView nur für die Seiten der DEXe (aero.xyz, app.uniswap.org,
pancake.xyz, www.sushi.com, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, up., Ramses) und DefiLlama. Vor jeder Seite setzt
sie `src/inpage/provider.ts` ein, einen EIP-1193-Provider, der sich auch per EIP-6963 als „Conan Money“
(mit dem Logo) meldet. Dessen Anfragen gehen über einen `WebMessageListener` (nur für `https://aero.xyz` mit Subdomains und
`https://app.uniswap.org`, `https://pancake.xyz`, `https://pancakeswap.finance`, `https://www.sushi.com` und den übrigen)
an die Bot-WebView, wo `src/app/browser-wallet.ts` sie beantwortet: Lesen geht unverändert an die RPC der
gewählten Chain, Transaktionen und Signaturen erst nach dem Dialog, den der Java-Teil als eigenes
Android-Fenster zeigt. Gesendet wird unter derselben Nonce-Sperre je Chain wie beim Bot.

`test/aero-abi-snapshot.json` enthält die Funktionssignaturen aus den kompilierten Aero-Verträgen und den
veröffentlichten Uniswap-V3-Artefakten (npm-Pakete `@uniswap/v3-core`, `v3-periphery`, `swap-router-contracts`);
`test/abi.test.ts` prüft, dass der Bot genau diese aufruft. Neu erzeugen (nach `e2e/vorbereiten.sh`):
`npx tsx e2e/abi-snapshot.ts`.

**Test gegen die echten Aero-Verträge** (lokal, ohne echtes Geld): `e2e/vorbereiten.sh` lädt die
Aero-CL-Verträge ([dromos-labs/metadex-slipstream-public](https://github.com/dromos-labs/metadex-slipstream-public),
Stand des Starts) und kompiliert sie mit [Foundry](https://getfoundry.sh). `npm run e2e` startet dann eine
lokale Chain mit Pool, Gauge, Gauge-Tape, Position-Manager, Router und Quoter und spielt durch:

- gestakte Position läuft nach oben aus dem Bereich: Entstaken, Abziehen, Tauschen, Neuanlegen, Staken
  über das echte Startkommando, inklusive Warten auf die Mindest-Stakezeit;
- ungestakte Position läuft nach unten aus dem Bereich, der Bot „stürzt“ zweimal mitten im Rebalance ab
  (vor dem Senden und direkt nach dem Swap) und macht danach korrekt weiter;
- eine signierte Transaktion geht verloren, der Bot erkennt das, prüft nach einer Minute noch einmal
  (eine nachhinkende Node könnte sie sonst fälschlich als verloren melden) und sendet den Schritt dann neu;
- `npm run status` zeigt den Plan, ohne etwas zu senden;
- Auto-Compound einer ungestakten Position: Gebühren einsammeln, tauschen, in dieselbe Position einzahlen;
- die Position wird mitten im Rebalance von Hand aufgelöst, der Bot bricht ab, ohne etwas anzufassen;
- die Position wird mitten im Compound an eine andere Wallet geschickt bzw. auf der Website geschlossen: der
  Bot bricht ab und zahlt nichts in die fremde Position ein, die eingesammelten Gebühren bleiben als Rest;
- die alte Position wird nach dem Abziehen geschlossen, während der Bot „abgestürzt“ ist: nach dem Neustart
  legt er die neue Position trotzdem fertig an.

Geprüft wird jeweils auch, dass fremdes Guthaben im Wallet unangetastet bleibt und die Reste stimmen.

**Test gegen Uniswap V3** (`npm run e2e:uniswap`, nach `e2e/vorbereiten.sh`): Die lokale Chain bekommt die
veröffentlichten, kompilierten Uniswap-V3-Verträge (Factory, NonfungiblePositionManager, SwapRouter02, QuoterV2;
derselbe Bytecode wie auf den echten Chains). Durchgespielt werden ein Rebalance über das echte Startkommando mit
`DEX=uniswap-v3` (gleiche Gebührenstufe, Ticks auf deren Raster, Rest unter 1 %), ein Compound und die
Statusabfrage, die die Position über `POOL_ADRESSE` findet.

**Test gegen PancakeSwap V3** (`npm run e2e:pancake`): dieselben Szenarien mit `DEX=pancake-v3`. `e2e/vorbereiten.sh`
holt dafür den Quelltext von [pancake-v3-contracts](https://github.com/pancakeswap/pancake-v3-contracts) (fester
Commit) und kompiliert PoolDeployer, Factory, NonfungiblePositionManager, SwapRouter und QuoterV2 mit solc 0.7.6
(`e2e/pancake-kompilieren.mjs`, prüft den Init-Code-Hash der Pools gegen den der echten Chains).

**Test der CAKE-Farm** (`npm run e2e:pancake-farm-fork`, ab 1.31.0): Fork der BNB Chain (Port 8556, `FORK_URL`
ändert das RPC) mit dem echten MasterChef V3 und dem echten USDT/WBNB-Pool 0,05 %. Prüft die Selektoren von
`src/masterchef.ts` gegen den Code des MasterChefs, bringt eine enge Position in die Farm, lässt die Uhr eine Stunde
laufen, schiebt den Preis heraus und lässt das Startkommando rebalancen (aus der Farm mit den CAKE, Tausch, neue
Position wieder in der Farm), dann ein Compound in der Farm. Die bekannten Testschlüssel haben auf echten Chains eine
EIP-7702-Delegation an einen „Sweeper“, der ein empfangenes NFT weiterschickt: Der Test setzt den Code der
Test-Wallets mit `anvil_setCode` auf leer. Das gilt für jeden Fork-Test, der ein NFT an eine Test-Wallet schickt.

**Test von Fables** (`npm run e2e:fables-fork`, ab 1.34.0): Fork der Robinhood Chain (Port 8559, `FORK_URL` ändert
das RPC) mit den echten Hooks, Pools, der Registry und dem Stream; Token holt der Test per Impersonation vom
PoolManager. (1) USDG/cbBTC mit einem Hook des neuen Baus: „Position anlegen“ des Traders (300 USDG ±3 %, gestakt),
großer Tausch aus der Range, Rebalance über das Startkommando mit Tausch, Nachlegen und Staken, Beobachten-Lauf;
(2) USDG/GLD mit einem Hook des ersten Baus: ungestakt, Compound der Gebühren (`claimFees`, dann Einzahlen in dieselbe
Range), Rebalance mit Staken, dann im Prozess Abholen, Verringern um 50 % und Erhöhen um 100 USDG; (3) FABLES-Claim
einer echten Wallet aus der Beweis-Datei, Betrag wie von der App gerechnet; (4, ab 1.41.0, allein mit
`FABLES_TEIL=eth`) Pools mit nativem ETH: ETH/USDG (alter Hook) aus USDG angelegt, Compound der Gebühren in ETH,
Rebalance mit Staken, Verringern um 50 % und Erhöhen um 100 USDG; ETH/PONS (neuer Hook) aus ETH angelegt und
rebalanced. Nach jedem Teil hat sich das ETH der Wallet genau um das Gas ihrer Transaktionen geändert (alles ETH des
Pools exakt umgewandelt), WETH und der andere Token um den gebuchten Rest.

**Test von Nest** (`npm run e2e:nest-fork`, ab 1.36.0): Fork von HyperEVM (Port 8561, `FORK_URL` ändert das RPC)
mit den echten Verträgen und Pools von Nest. Der Test ersetzt den Unterzeichner des `GaugeRewarder` (Speicherplatz
0x100) durch einen eigenen Schlüssel und spielt den Server von Nest nach (Unterschriften wie der echte, Meldungen
gezählt). Eine Position im Pool WHYPE/USDC, ein großer Verkauf aus der Range, dann ein Rebalance mit 1.000 NEST
(abgeholt, getauscht, neu angelegt; Meldungen für Abholen, Abziehen und Anlegen), die Karte mit den offenen NEST, ein
Compound mit 500 NEST und „Abholen“ von 200 NEST ins Wallet. „Position anlegen“ prüft `FORK_CHAIN=999
FORK_DEXES=nest-cl npm run fork:anlegen` (300 USDC ±5 %, Meldung an den Server).

**Test von Alandale** (`npm run e2e:alandale-fork`, ab 1.40.0): Fork der Robinhood Chain (Port 8563) mit den echten
Verträgen und Pools von Alandale, gebaut wie der Test von Nest: eigener Unterzeichner im `GaugeRewarder`
(Speicherplatz 0x100), nachgespielter Server (`/api/claim?address=`), eine Position im Pool WETH/USDG, Rebalance mit
1.000 LUTE, Compound mit 500 LUTE, „Abholen“ von 200 LUTE; geprüft wird auch, dass die App dem Server nichts meldet.
„Position anlegen“: `FORK_CHAIN=4663 FORK_DEXES=alandale FORK_DEAL=1 npm run fork:anlegen` (300 USDG ±5 %).

**Test gegen SushiSwap V3** (`npm run e2e:sushi`): dieselben Szenarien mit `DEX=sushi-v3`, mit den Uniswap-Verträgen
und dem ersten V3-SwapRouter aus `@uniswap/v3-periphery` (wie SushiSwap ihn auf den echten Chains nutzt).

**Test gegen Uniswap V4** (`npm run e2e:uniswap-v4`): `e2e/vorbereiten.sh` holt die veröffentlichten, kompilierten
Verträge aus den npm-Paketen `@uniswap/v4-core` 1.0.2, `v4-periphery` 1.0.3 und `universal-router` 2.0.0
(`e2e/uniswap-v4-artefakte.mjs`, nur die nötigen Dateien): PoolManager, PositionManager, StateView, V4Quoter,
UniversalRouter, WETH9 und Permit2 (dessen Laufzeit-Code an der echten Adresse). Durchgespielt werden: V1 Rebalance
einer ETH/USDC-Position mit nativem ETH über das echte Startkommando (`DEX=uniswap-v4`; Gas-ETH unberührt, Freigaben
begrenzt), V2 Compound, V3 ein reiner Token-Pool, V4 Statusabfrage und die Meldung ohne `POSITION_ID`, V5 die App:
Tauschen ETH↔USDC direkt im V4-Pool und „Im Bot anlegen“ (Trader). Seit 1.42.0 prüft er an den Events von Permit2,
dass Bot und App nur signierte Permits nutzen (keine `Permit2.approve`-Transaktion).

**Test gegen Algebra** (`npm run e2e:algebra`, ab 1.66.3, Port 8557): die kompilierten Verträge aus den npm-Paketen
`@cryptoalgebra/core` 2.0.0 und `periphery` 1.0.0 (Algebra 1.0, wie QuickSwap) sowie `integral-core` 1.2.10 und
`integral-periphery` 1.2.5 (Integral, wie Blackhole und Thena); `e2e/algebra-artefakte.mjs` holt sie aus den Paketen und setzt
den Code-Hash des Pools in Factory und Position-Manager ein (der veröffentlichte passt nicht zum veröffentlichten Pool). A1 und A2
vergleichen `PoolBooks.growth` mit dem, was eine echte Position verdient hat, auch nach einem Tausch weit weg vom Preis.

**Test auf einer Kopie von Base** (`npm run e2e:uniswap-v4-fork`, braucht Internet): anvil kopiert den Stand von Base
(`E2E_FORK_URL`, Standard `https://mainnet.base.org`), der Bot arbeitet mit den echten V4-Verträgen aus
`src/dexes.ts` im echten ETH/USDC-Pool (0,05 %): eine Position knapp über dem Preis wird abgezogen, zur Hälfte
getauscht und neu angelegt. Alles bleibt lokal. Standard: Wallet ohne Code, Permit2-Freigaben als Signatur; mit
`FORK_7702=1` behält der Testschlüssel seine EIP-7702-Delegation der echten Chain, dann Freigabe-Transaktionen.

**Test mit Farming auf einer Kopie von Avalanche, BNB Chain bzw. HyperEVM** (`npm run e2e:integral-fork`, `FORK_CHAIN=43114`
für Blackhole, `56` für Thena, `999` für KittenSwap, `1` für Supernova auf Ethereum): Eine Position kommt in die echte Farm, verdient eine Stunde, ein
Verkauf schiebt den Preis aus der Range; der Bot holt sie aus der Farm, tauscht die Rewards, legt neu an und bringt sie
wieder in die Farm. Danach ein Compound in der Farm (bei KittenSwap nach 12 Stunden, sonst lägen die KITTEN unter der
Staubgrenze des Bots). Auf HyperEVM schicken die Test-Wallets höchstens 2,5 Mio. Gas (kleine Blöcke).

**Test von Hybra auf einer Kopie von HyperEVM** (`npm run e2e:hybra-fork`, Port 8562): Eine Position im echten Pool
WHYPE/USDC CL50 wird gestakt wie in der App, die Suche findet sie als die der Wallet, nach einer Stunde zahlt der
GaugeManager die HYBR aus (80 % der rHYBR); ein Verkauf schiebt den Preis aus der Range, der Bot holt die Position aus
dem Gauge (mit den HYBR), tauscht sie, legt neu an und staked wieder. Danach die APR-Zeile und ein Compound nach 12
Stunden.

**Test der App** (`npm run test:app`, braucht zusätzlich Playwright mit Chromium): Die gebaute Oberfläche
läuft in Chromium, der Java-Teil wird durch einen Platzhalter ersetzt, die Chain ist dieselbe lokale wie oben.
Durchgespielt werden Einrichtung mit falschem Schlüssel und mit Seed-Phrase (Konto 3), Position hinzufügen
mit APR live, Range-Dialog mit APR je Range und eigener Eingabe, Modus „Automatisch“, ein automatischer
Rebalance mit Staken, ein Compound mit AERO-Tausch, Netzwerke einstellen, Neustart der App und „Wallet
entfernen“. Dazu der Browser: Er spielt aero.xyz nach (Wallet per EIP-6963 finden, verbinden, Chain
wechseln, unbekannte Chain und `eth_sign` abgelehnt, Anfragen fremder Seiten abgewiesen), gibt Token frei
und legt über den echten Position-Manager eine Position an. Die erste wird im Dialog abgelehnt und
nicht gesendet, die zweite bestätigt. Danach muss die Position von selbst in der App stehen und nach dem
Schließen des Browsers der Dialog „Neue Position“ kommen. Anschließend wird sie im Browser gestakt
(Freigabe für den Gauge, Einzahlen), und die App muss sie als gestakt zeigen und weiter verwalten. Eine
weitere Position legt ein Hilfsvertrag an und stakt sie im selben Schritt für die Wallet (wie „Deposit“ auf
aero.xyz); auch sie muss von selbst in die App kommen. Beim Neustart muss die App eine solche Position, die
sie verpasst hat, aus dem Protokoll nachholen. Danach wird je eine Position auf der Chain geschlossen, geleert und an
eine andere Wallet geschickt: Die App muss sie als „Nicht mehr da“ zeigen und nach der Bestätigung von selbst
entfernen, mit Benachrichtigung, die übrigen bleiben. Und ohne Bot muss die offene App alle 15 Sekunden neu lesen, im
Hintergrund gar nicht und beim Öffnen sofort. Außerdem: der Titel der Benachrichtigung nach dem
Rebalance („✅ Rebalanced · …“), die Reiter mit Zurück-Taste, der Pool-Finder (Gruppen, Suche, „Bot-fähig“
für Aero und Uniswap V3, nicht für altes Aerodrome), die Wallet (Guthaben, QR-Code, Senden von USDC und ETH mit
Prüfungen und Fingerabdruck/PIN; abgelehnt wird nichts gesendet), Tauschen von USDC gegen WETH im Pool mit dem besten
Kurs, die immer sichtbaren Rewards, der Hinweis auf einen besseren Pool (zweiter WETH/USDC-Pool mit CL50) mit
„Dort anlegen“ (nur USDC eingesetzt, Tausch ins Verhältnis, Anlegen, Staken, danach im Bot), „Im Bot anlegen“ im
Pool-Finder, die Auswahl „Hervorgehoben“, Favoriten und APR über 30 Tage im Pool-Finder, die Bridge mit einem
nachgespielten Relay (Angebot geprüft, Freigabe genau des Betrags, Einzahlung gesendet, Status „Angekommen“), der
Ausweg ohne Antwort von KyberSwap (direkt im Pool), der Verlauf der Wallet und PancakeSwap unter „DEXe“, die Sicherheits-Einstellungen, der Hinweis bei ausgeschalteten
Benachrichtigungen, die Test-Benachrichtigung und die Update-Karte („Nach Updates suchen“, Neuerungen, Download). Screenshots landen im
Ordner aus `SCREENSHOTS`.

Factory-Registry, Voter und Voting-Rewards stammen aus anderen Aero-Repositories und sind im Test durch
einfache Platzhalter (`e2e/Mocks.sol`) ersetzt, ebenso das Pool-Tape, dessen Quelltext nicht öffentlich ist.

Verwendete Verträge (auf allen Aero-Chains gleich, laut `deployment-addresses/cl-*.json` im Aero-Repository):

| Vertrag | Adresse |
|---|---|
| Position-Manager (NFT „AERO-CL“) | `0x4857DB576eE0e45F10525eC59527BfD10beeC60b` |
| Swap-Router | `0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418` |
| Metaquoter | `0x1dDfeC5058180C207F55BB77D95AcDd0d8227868` |

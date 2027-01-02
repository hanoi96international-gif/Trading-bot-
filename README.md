# Conan Money

<img src="src/assets/logo.webp" width="96" alt="Logo von Conan Money">

**Conan Money** (bis 1.4.0 „Aero-Bot“) ist ein Bot für deine Liquiditätspositionen auf
**[aero.xyz](https://aero.xyz)**, auf **Uniswap V3** (ab 1.4.0), **Uniswap V4** (ab 1.9.0), **PancakeSwap V3** (ab 1.7.0, ab 1.31.0 mit CAKE-Farm auf BNB Chain), **SushiSwap V3** (ab 1.8.0), **QuickSwap V3** und **Camelot V3** (ab 1.11.0), **Pharaoh V3** (ab 1.12.0), **Blackhole CLMM** und **Thena Integral** mit Farming (ab 1.13.0), **up.** (ab 1.18.0), **Ramses V3** (ab 1.21.0), **Fables** (ab 1.34.0), **Nest** auf HyperEVM (ab 1.36.0), **KittenSwap** mit Farming auf HyperEVM (ab 1.37.0), **Hybra** auf HyperEVM (ab 1.38.0), **Supernova** mit Farming auf Ethereum (ab 1.39.0), **Alandale** auf der Robinhood Chain (ab 1.40.0), **CommunityV3** auf Ethereum, **Agni** auf Mantle und die alten Pools von **Aerodrome** und **Velodrome** (ab 2.3.3), auf Solana **Orca** und **Raydium** (ab 1.22.0). Die Android-App ist zugleich eine eigene Wallet mit App-Sperre, ab 1.21.0 auch für **Solana**: Tauschen über alle DEXe einer Chain (jeder Tausch nimmt automatisch den besten Weg: direkter Pool, KyberSwap oder Velora), Bridge zwischen Chains und nach Solana (Relay), Tauschen auf Solana über Jupiter, Raydium und Relay und ein Pool-Finder für alle EVM-Chains (DefiLlama, KyberSwap Earn, Merkl, GeckoTerminal). Ab 1.15.0 kommen **Bots** dazu, die selbstständig handeln: Sparplan, Kurs-Orders (Kauf-Limit, Gewinnmitnahme, Stop-Loss, Trailing-Stop, Preisalarm), Gas-Wächter, Zins-Optimierer (Stablecoins im besten Vault) und Ernte-Bot (Merkl-Rewards abholen und tauschen), mit Testmodus, Limits und Not-Aus. Läuft der Preis aus deiner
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
| DEXe | Aero, Uniswap V3 (alle EVM-Chains der App außer Mantle: Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, Avalanche, Robinhood Chain, Unichain, Ink, X Layer, ab 2.3.3 HyperEVM und Arc), Uniswap V4 (dieselben, ohne Hook oder mit einem Hook, der beim Ein- und Auszahlen keine Beträge verändern darf), PancakeSwap V3 (Base, Ethereum, Arbitrum, BNB Chain, ab 1.54.0 Robinhood Chain; auf BNB Chain ab 1.31.0 auch in der CAKE-Farm), SushiSwap V3 (Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, ab 2.3.3 Robinhood Chain), CommunityV3 (Ethereum, ab 2.3.3), Fluxion und ab 2.3.3 Agni (Mantle), Aerodrome (alt) (Base, ab 2.3.3), Velodrome (alt) (OP Mainnet, Ink, Unichain, ab 2.3.3), QuickSwap V3 (Polygon), Camelot V3 (Arbitrum), Pharaoh V3 (Avalanche), Blackhole CLMM (Avalanche), Thena Integral (BNB Chain), Supernova (Ethereum), up., Ramses V3, Fables und Alandale (Robinhood Chain), Project X, HyperSwap V3, Ramses V3, Nest, KittenSwap und Hybra (HyperEVM) | Aero, Uniswap V3, Uniswap V4, PancakeSwap V3, SushiSwap V3, QuickSwap V3, Camelot V3, Pharaoh V3, Blackhole CLMM, Thena Integral, up., Ramses V3, Fables, Nest, KittenSwap, Hybra, Supernova, Alandale, Project X, HyperSwap V3, Fluxion, CommunityV3, Agni, Aerodrome (alt) oder Velodrome (alt) über `DEX` |
| Wallet: Guthaben (mit Positionen und gestaktem Anteil), Empfangen (QR-Code), Senden, Tauschen, Verlauf; ab 2.0.0 mehrere Konten, neue Wallet, Adressbuch, Namen, QR-Scanner, Browser für jede Seite mit Vorschau; ab 2.2.0 Tabs im Browser, NFTs ansehen und senden, Beträge auf Wunsch in Euro | ja, mit App-Sperre (Fingerabdruck, Gesicht oder PIN) | nein |
| Bridge zwischen Chains (Relay) | ja (ab 1.8.0), ab 1.21.0 auch von und nach Solana | nein |
| Solana-Wallet: Guthaben, Empfangen, Senden, Tauschen (Jupiter, Raydium, Relay) | ja (ab 1.21.0) | nein |
| Solana-Positionen auf Orca, Raydium, Meteora (DLMM), Byreal und PancakeSwap: anzeigen, anlegen, rebalancen, Compound, Schutz | ja (ab 1.22.0, Meteora ab 1.48.0, Schutz ab 1.58.0, Byreal und PancakeSwap ab 2.4.0) | nein |
| Pool-Finder (Pools mit der höchsten APR auf allen EVM-Chains, mit Suche und Filtern; Hinweis auf einen besseren Pool) | ja | nein |
| Bots: Sparplan, Kurs-Orders, Gas-Wächter, Zins-Optimierer, Ernte-Bot (Merkl) | ja (ab 1.15.0) | nein |
| Rewards bei Merkl (Kampagnen für Pools und Vaults): anzeigen und abholen | ja (ab 1.59.0) | nein |
| Schlüssel | privater Schlüssel oder Seed-Phrase, verschlüsselt im Android-Keystore | privater Schlüssel in der Datei `.env` |

## Anleitung

| Thema | Worum es geht |
|---|---|
| [Was der Bot genau macht](anleitung/ablauf.md) | Rebalance, Compound und Schutz Schritt für Schritt |
| [Positionen in der App](anleitung/positionen.md) | Aufbau der App, Modus, Range und APR, Gewinn und Verlust, Hintergrund, Grenzen |
| [Pools und Vaults finden](anleitung/pools-und-vaults.md) | Pool-Finder und Vault-Finder: Filter, Zahlen, Warnungen |
| [ETF & Aktien](anleitung/etf-aktien.md) | Fonds, Aktien und Edelmetalle als Token |
| [Wallet, Konten, Bridge](anleitung/wallet.md) | Guthaben, Senden, Tauschen, mehrere Konten, Merkl, HyperCore, Sicherheit |
| [Solana](anleitung/solana.md) | Wallet, Tauschen, Positionen auf Orca, Raydium, Meteora, Byreal und PancakeSwap |
| [Bots](anleitung/bots.md) | Sparplan, Kurs-Orders, Wächter, Lern-Trader und die anderen |
| [Verlauf, Steuer, Tagesbericht](anleitung/auswertung.md) | Tabelle der Transaktionen, Steuer-Übersicht, Benachrichtigungen |
| [DEXe und Chains](anleitung/dexe.md) | was auf welchem DEX geht und was dort anders ist |
| [iPhone und iPad](anleitung/iphone-und-ipad.md) | die Web-App: einrichten, Tresor, was anders ist als auf Android |
| [Bot auf einem Rechner](anleitung/rechner-bot.md) | Einrichtung, alle Einstellungen, Telegram |
| [Für Entwickler](notes/entwickler.md) | selbst bauen, Tests, Aufbau, Neuerungen je Version |

## Wichtig: MetaMask und der private Schlüssel

Ein Bot kann nicht in MetaMask klicken. Er braucht den **privaten Schlüssel** des Kontos, um selbst
Transaktionen zu unterschreiben. Wer diesen Schlüssel hat, hat volle Kontrolle über das Konto. Deshalb:

1. **Leg in MetaMask ein eigenes Konto nur für den Bot an** (Kontoauswahl → „Konto hinzufügen“), z. B. „Conan Money“.
   Nimm nicht dein Hauptkonto.
2. Bring die Position in dieses Konto. Am einfachsten: auf aero.xyz mit dem neuen Konto eine neue Position
   anlegen, in der App geht das direkt im [Browser der App](anleitung/positionen.md). (Eine bestehende Position müsstest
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
[„iPhone und iPad“](anleitung/iphone-und-ipad.md)).

In der App geht statt des Schlüssels auch die **Seed-Phrase** (geheime Wiederherstellungsphrase). Die App
leitet daraus die Konten genauso ab wie MetaMask (Konto 1, Konto 2, …), du wählst das Bot-Konto, und sie
speichert nur dessen privaten Schlüssel. Bedenke aber: Die Seed-Phrase öffnet **alle** Konten deiner
Wallet. Sicherer ist es, nur den privaten Schlüssel des Bot-Kontos einzugeben.

## Android-App

### Installieren

1. Die APK aufs Handy bringen und antippen. Am einfachsten im Handy-Browser diesen Link öffnen, dann lädt
   sie direkt herunter:
   [Conan Money herunterladen (aero-bot-2.4.2.apk)](https://github.com/hanoi96international-gif/Trading-bot-/raw/main/release/aero-bot-2.4.2.apk).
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
klappt nur, wenn die neue APK mit demselben Schlüssel signiert ist wie die alte (siehe [Selbst bauen](notes/entwickler.md)).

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

### Einrichten

0. Noch keine Wallet? **„Neue Wallet anlegen“** (ab 2.0.0) erzeugt eine mit zwölf Wörtern zum Aufschreiben, siehe
   [unten](anleitung/wallet.md#mehrere-konten-neue-wallet-adressbuch-scanner-ab-200).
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
| „Position … gibt es im Aero-Position-Manager nicht“ | Beim Hinzufügen: Eine alte Position von Aerodrome oder Velodrome gehört unter „Finden“ → „DEXe“ zu „Aerodrome (alt)“ bzw. „Velodrome (alt)“ (ab 2.3.3; am Rechner `DEX=aerodrome`, `aerodrome-2`, `aerodrome-3` oder `velodrome`). Oder das Netzwerk bzw. die `RPC_URL` gehört zur falschen Chain. Am Rechner: die Position wurde auf aero.xyz geschlossen, `POSITION_ID` ändern. |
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

# Solana

[Zurück zur Übersicht](../README.md)

## Solana: Wallet, Senden, Tauschen (ab 1.21.0)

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
  Token, die Jupiter nicht geprüft hat, tragen „nicht geprüft“; heißen sie wie ein bekannter Coin, zeigen sie
  ab 2.3.1 ein Fragezeichen statt dessen Logo. Antwortet Jupiter gerade nicht, sagt die App das, statt
  „nicht geprüft“ zu schreiben. Der Wert zählt im Gesamtguthaben mit (Aufteilung „Solana“).
- **Empfangen:** Adresse als QR-Code. Nur für SOL und Solana-Token; von einer EVM-Chain kommt Geld nur über die
  [Bridge](wallet.md) hierher.
- **Senden:** SOL oder einen Token an eine Solana-Adresse. Die App lehnt die eigene Adresse ab, warnt bei einer
  Programmadresse (z. B. einem Multisig-Tresor), legt das Token-Konto des Empfängers an, wenn es fehlt (etwa
  0,002 SOL), und simuliert die Überweisung. Erst danach zeigt sie Betrag und Gebühr, und nach „Senden“ und
  Fingerabdruck/PIN wird signiert.
- **Tauschen** (Reiter „Swap“ → „Solana“, oder „Tauschen“ an der Solana-Karte): „Von“ ein Token der Wallet, „Zu“ ein
  bekannter Token oder einer aus der Suche (Name, Symbol, Adresse), Betrag, höchste Slippage (0,1 bis 3 %, Standard
  0,5 %). **„Angebote holen“** fragt gleichzeitig **Jupiter** (Aggregator über die meisten DEXe von Solana: Orca,
  Raydium, Meteora …), **Raydium** (eigener Router) und **Relay**. Das Angebot mit den meisten Token ist vorgewählt, **ab
  2.3.3** kannst du unter „Weg wählen“ jedes andere antippen; daneben steht, was es weniger bringt. Was gerade nicht geht, steht mit dem Grund
  darunter. Von einem Weg, den du gewählt hast, weicht die App nie ab: Besteht er die Prüfung vor dem Senden nicht, geht nichts
  hinaus, und sie zeigt dir die anderen. Ein Angebot gilt 30 Sekunden, danach rechnet die App neu.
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
- **Jupiter (Solana), ab 1.70.2:** Kurse, Guthaben und Tausche auf Solana kommen vor allem von Jupiter. Der freie Zugang ohne Schlüssel soll abgeschaltet werden (Datum offen). Unter
  **Optionen → Jupiter (Solana)** trägst du einen kostenlosen Schlüssel von developers.jup.ag/portal ein; die App prüft ihn vor dem Speichern. Ohne Schlüssel läuft alles weiter: Ist der alte Zugang
  zu, nimmt die App von selbst den neuen. Sagt Jupiter „zu viele Anfragen“, wartet die App und fragt noch einmal, statt einen Fehler zu zeigen; mit Schlüssel geht es schneller. Der Schlüssel darf nur Jupiter fragen, nie über Geld verfügen.

## Solana-Positionen: Orca, Raydium, Meteora, Byreal und PancakeSwap (ab 1.22.0, Meteora ab 1.48.0, Byreal und PancakeSwap ab 2.4.0)

**Neu in 2.4.0: Byreal und PancakeSwap auf Solana.** Beide haben Pools wie Raydium CLMM, und der Bot kann dort dasselbe: Anlegen, Rebalance, Compound, Abholen, Auflösen, Schutz. Ihre Pools stehen im Pool-Finder, ihre Kacheln auf der Seite „DEXe“.
- **Byreal** ist der DEX von Bybit, dort handeln auch xStocks (SPYx, CRCLx) und wXRP. Der Pool behält ein Fünftel der Gebühren, die angezeigte APR ist schon ohne diesen Teil.
  Bei vier Pools (USDC/USDT, SOL/USDC, USD1/USDC) bewegt sich die Gebühr mit dem Markt. Dort zeigt die App, was Händler im Schnitt wirklich bezahlt haben; die Zahl ändert sich deshalb mit der Zeit ein wenig.
  In der Web-App für das iPhone findet die Suche bei Byreal und PancakeSwap nur die Pools, die im Verzeichnis der App stehen (ohne die ganz kleinen).
  Die Seite von Byreal öffnet sich nicht in jedem Land. Die App braucht sie nicht: Sie liest die Pools direkt aus der Chain.
  **Extra-Rewards vergibt Byreal nur über die eigene Seite:** Die App kann sie nicht abholen und zählt sie deshalb nicht mit. Hast du eine Position mit solchen Rewards, hole sie dort ab, bevor der Bot sie neu aufstellt.
- **PancakeSwap** führt für jede Range ein eigenes Konto. Wer eine Range als Erster benutzt, bezahlt dessen Miete (rund 0,0025 SOL), dazu fehlende Tick-Arrays. Das kommt nicht zurück und steht wie immer vor dem Anlegen groß da. Ein Rebalance in eine neue Range kostet das wieder.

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
- **Anlegen:** Im **Pool-Finder** („Finden“, ab 1.23.0; Chain „Solana“) stehen die Pools von Orca, die
  konzentrierten von Raydium und die DLMM-Pools von Meteora. **Ab 2.3.3** kommen sie aus den Listen der drei DEXe selbst
  (über das Pool-Verzeichnis der App), bis dahin vor allem aus DefiLlama. Fehlt dir einer, füge im Finder seine Adresse oder
  die des Token in die Suche ein (ab 2.3.3): Die App fragt den DEX direkt. **„Im Bot anlegen“** zeigt die Pools des Paars bei diesem DEX (der
  aus dem Finder zuerst, markiert). Oder „Finden“ → „ETFs, Aktien“ → beim Token **„Pools auf Solana“**. Die App fragt Raydium und Orca nach den
  Pools des Tokens (ab 1.000 $ Liquidität, die größten zuerst, mit Gebühr, TVL und APR der letzten 24 Stunden). Bei
  einem Pool **„Anlegen“**: Beträge, Range (siehe oben) und
  wahlweise „Automatisch rebalancen und Erträge einzahlen“. Der Bot tauscht den passenden Teil in den anderen Token
  (über Jupiter, Raydium oder Relay wie beim Tauschen), legt die Position an und zahlt ein. Kosten: Gebühren und die
  Miete der Position (Raydium 0,003, Orca 0,005, Meteora 0,02 SOL, kommt beim Auflösen zurück); fehlt ein Tick- oder Bin-Array für die Range,
  kostet es einmalig etwa 0,027 SOL (bleibt im Pool, kommt nicht zurück; bei Orca meist weniger). Der Bot liest die Miete
  an der Chain und rechnet sie beim Tausch und Einzahlen mit ein. Hat Jupiter einen Token des Pools nicht geprüft, steht
  das vor dem Einzahlen da, mit seiner Adresse (ab 2.3.1).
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
  eingestellt) und zahlt wieder ein. Nennen andere Pools einen anderen Preis als dieser, wartet er vorher
  (ab 2.3.3, siehe „Weggesprungener Preis“ in [Was der Bot genau macht](ablauf.md)). Bei **Orca** bleibt es dieselbe Position (dasselbe NFT, nur die Range wird
  verschoben), bei **Raydium** schließt er sie und legt eine neue an (neues NFT). Die Erträge zahlt er automatisch
  wieder ein, sobald es sich lohnt (siehe unten), oder nach festen Stunden (ab 1 $), oder nie. Rewards in anderen Token als denen des Paars (z. B. ORCA,
  RAY oder ein Token des Projekts) tauscht er ab 1.53.0 bei Rebalance und Compound in den Token des Paars, von dem
  gerade weniger da ist (über Jupiter, Raydium oder Relay wie beim Tauschen), und zahlt sie mit ein. Ein Reward unter
  1 $, ohne Preis bei Jupiter oder ohne Weg zum Tauschen bleibt im Wallet; der Verlauf der Position nennt den Grund.
  Schweigen nur gerade alle Tausch-Dienste, wartet er damit ab 2.3.3 ein paar Minuten, statt den Reward gleich aufzugeben.
  „Abholen“ und „Auflösen“ lassen die Rewards wie bisher im Wallet.
- **Kein Tausch um jeden Preis (ab 2.3.3):** Bringt das beste Angebot mehr als 5 % weniger, als der Token am Markt wert ist, nimmt
  der Bot es nicht. Das galt bisher nur beim Auflösen und beim Schutz, jetzt bei jedem Tausch, den er von selbst macht. Kennt niemand einen
  Marktkurs, zählt der Kurs des Pools. Was er dann tut:
  - **Rebalance und Umzug** warten. Die Token liegen so lange im Wallet, du bekommst eine Meldung, und auf der Karte kannst du abbrechen.
    Sind sich nur Pool und Markt nicht einig, zählt nach einer Stunde der Kurs des Pools, sonst läge das Geld womöglich für immer da.
  - **Compound und Erhöhen** zahlen ein, was ohne Tausch passt. Der Rest bleibt im Wallet und geht beim nächsten Mal mit hinein.
  - **Anlegen** bricht ab, dein Geld bleibt im Wallet. Rewards bleiben ebenfalls dort.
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
  **Verlust-Stop** (siehe [Bots](bots.md)), und „Auflösen“ sowie „Alle Positionen auflösen“ tauschen auf Wunsch auch Paare ohne Dollar-Token in USDC.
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

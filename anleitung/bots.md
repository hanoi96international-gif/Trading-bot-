# Bots

[Zurück zur Übersicht](../README.md)

## Bots (Reiter „Bots“, ab 1.15.0)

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
| **Zins-Optimierer** | parkt einen Token, der im Wallet herumliegt (z. B. USDC), im Vault mit dem besten Zins, in den die App einzahlen kann (Vault-Finder, mindestens 14 Tage Daten, wählbare Mindest-TVL, Standard 1 Mio. $). Er wechselt, wenn ein anderer Vault einen Tag lang klar mehr bringt (Standard 1 Prozentpunkt) und der Mehrertrag eines Monats das Gas des Wechsels mindestens dreimal deckt. „Bleibt im Wallet“ hält einen Betrag zurück. Ohne „Reward-APY mitzählen“ zählt nur der Grundzins. Ab 1.30.1 zeigt die Karte Vault, Protokoll, TVL, Eingezahlt, Wert jetzt, APR und Zinsen bisher (auch über Wechsel hinweg); er zählt und bewegt nur seine eigenen Anteile am Vault und lässt das freie Geld eines Portfolio-Traders in Ruhe. **Ab 1.53.0:** Ein Wechsel bewegt das schon Geparkte ganz, auch wenn es über „Höchstens je Aktion“ liegt (vorher wechselte er dann nie); freies Geld im Wallet kommt dabei nur im Rahmen der Limits mit. Eine Einzahlung in den bisherigen Vault startet die Wartezeit für einen besseren nicht mehr neu (vorher wechselte er nie, solange regelmäßig neues Geld kam). **Ab 1.62.0** auch auf Solana: Dollar zu Jupiter Lend, siehe unten Vaults, die beim Einzahlen oder Abheben zusammen mehr als 0,1 % behalten, lässt er aus. |
| **Ernte-Bot** | holt Rewards von [Merkl](https://merkl.xyz) ab (Merkl zahlt sie für viele Pools und Vaults, z. B. Morpho) und tauscht sie in einen Stablecoin oder den Gas-Coin, oder behält sie. Vorher prüft er Merkls Stand am Vertrag (Root und bereits Abgeholtes) und simuliert das Abholen. Er holt ab, wenn zusammen mindestens der eingestellte Betrag offen ist (Standard 5 $); getauscht wird nur, was das Abholen gebracht hat. Scheitert ein Tausch mehrmals, bleibt der Reward im Wallet (ab 1.53.0; vorher scheiterte der Bot daran, bis er sich abschaltete) |
| **Sparplan** | kauft regelmäßig für einen festen Betrag (stündlich bis alle 30 Tage), z. B. täglich 50 USDC in ETH. Der Betrag gilt in dem Token, mit dem gezahlt wird (mit USDC also in Dollar); das Formular nennt den Token, zeigt den Dollarwert und warnt, wenn er über „Höchstens je Aktion“ liegt (dann kauft der Bot je Kauf nur bis zum Limit). Vorgewählt sind der Stablecoin mit dem größten Guthaben zum Zahlen und der Gas-Coin zum Kaufen. Wahlweise nur bis zu einer Kaufgrenze und „Mehr bei Rücksetzern“: 1,5-fach, wenn der Kurs 10 % unter dem Schnitt von 30 Tagen liegt, halb so viel 20 % darüber (nachgerechnet: im Mittel 1 bis 2,5 % günstigerer Durchschnittskurs); reicht das Guthaben bei einem Rücksetzer nur für den normalen Betrag, kauft er ab 1.53.0 den normalen (vorher ließ er den Kauf ganz aus). **Ab 1.52.0:** die Karte nennt die nächste Abbuchung auf die Minute (Wochentag, Datum, Uhrzeit, Betrag in Dollar, Zeit bis dahin) und die drei Termine danach; im Formular „Erster Kauf“ bzw. „Nächster Kauf“ sofort, wie geplant oder zu einem Termin (Datum und Uhrzeit), danach im gewählten Abstand zur selben Uhrzeit. „Erinnerung vor dem Kauf“ (keine, 1, 3, 12 Stunden, 1 oder 3 Tage; neu und für ältere Sparpläne 12 Stunden bei täglichen Käufen) meldet den Kauf vorher mit dem freien Guthaben. Reicht das Guthaben nicht, meldet er das bis zu einen Tag vorher (auch ohne Erinnerung, höchstens alle 12 Stunden), die Karte zeigt „Guthaben reicht nicht“ und wie viel fehlt, die Übersicht einen Hinweis; sonst „Frei im Wallet: …, reicht für n Käufe (der letzte: …)“. Eine Änderung von Betrag, Modus oder Abstand lässt den geplanten Termin stehen (vorher begann der Plan neu und kaufte sofort) |
| **Kurs-Order** | Kauf-Limit (kauft, sobald ein Token höchstens einen Preis kostet), Gewinnmitnahme, Stop-Loss, Trailing-Stop (verkauft, wenn der Kurs um x % unter seinen Höchstkurs seit dem Anlegen fällt) und Preisalarm über/unter (meldet sich nur). Ausgelöst wird erst, wenn die Bedingung zweimal hintereinander gilt (mindestens 10 Sekunden auseinander), mit Kursen, die höchstens 5 Sekunden alt sind. Was die Order bewegt, steht beim Auslösen fest; über dem Limit je Aktion geht sie in mehreren Teilen (Stop-Loss und Trailing-Stop ab 1.53.0 ohne auf das Limit des Tages zu warten) |
| **Positions-Schutz** (ab 1.16.0) | schützt eine Position: Fällt der Kurs eines ihrer Token auf eine Grenze (oder, nachlaufend, um x % unter seinen Höchstkurs seit dem Anlegen), löst er die Position auf wie „Auflösen“ und tauscht auf Wunsch in den anderen Token des Paars. Solange die Bedingung gilt, wartet ein automatischer Rebalance (er würde den fallenden Token nachkaufen). Ohne eigene Limits, er handelt auch über der Gasgrenze. **Ab 1.69.0** auch als **Verlust-Stop**, ab 2.2.0 auch als **Gewinnmitnahme**, siehe unten. Er verkauft nie in einen Token, der nur so heißt wie ein bekannter Coin (ein „USDC“, den keine Liste der App bzw. auf Solana Jupiter nicht kennt): Dann löst er die Position auf, und beide Token bleiben im Wallet; das Formular sagt es schon beim Anlegen (ab 2.3.1) |
| **Pool-Wechsler** (ab 1.56.0) | zieht eine Position von selbst in einen klar besseren Pool desselben Paars auf derselben Chain um (andere Gebührenstufe oder anderer DEX), wenn der andere 24 Stunden lang klar mehr bringt und sich der Umzug nach Kosten deutlich lohnt; ab 1.57.0 auf Wunsch auch auf eine andere Chain (mit Relay); siehe unten |
| **Gas-Wächter** | kauft auf den gewählten Chains Gas-Coin (ETH, BNB, POL, AVAX …, ab 1.61.0 auch SOL) nach, sobald er unter eine Untergrenze fällt (Standard 3 $, aufgefüllt bis 10 $), bezahlt mit dem Stablecoin, von dem am meisten im Wallet liegt |
| **Portfolio-Trader** (ab 1.26.0) | Budget freigeben, den Rest macht er: kauft und verkauft große Coins (Standard BTC, ETH, BNB, AVAX, HYPE, LINK, AAVE, UNI, Gold) auf allen gewählten Chains nach einer gemessenen Trendregel; siehe unten |
| **Funding-Carry** (ab 1.54.0) | hält einen Coin (BTC, ETH, HYPE, SOL) im Spot-Konto von HyperCore und shortet ihn gleich groß auf Hyperliquid: Der Kurs hebt sich auf, übrig bleibt das Funding, das die Longs den Shorts zahlen. Er nimmt den Coin, der in den letzten drei Wochen am meisten zahlte; siehe unten |
| **Lern-Trader** (ab 1.25.0, neu gebaut in 1.70.0) | handelt einen Coin nach dem Marktzyklus: dabei, solange der Trend des Coins und der von Bitcoin nach oben zeigen. Lernt jede Woche dazu, benennt die Ursache jedes Verlusts und steigt Level für Level auf („Road to Glory“). Echtes Geld erst ab Level „Trader“ und nur mit dem Budget, das du ihm zuweist; siehe unten |

### Gewinn & Verlust: raus bei zu viel Verlust oder genug Gewinn (ab 1.69.0, Gewinn ab 2.2.0)

Knopf „Schutz“ an der Position (EVM und Solana) oder Reiter Bots → „Positions-Schutz“ → Auslöser **„Gewinn & Verlust“**:

- **Verlust:** 5, 10, 15, 20 % oder eine eigene Zahl, oder aus. **Gewinn:** 10, 20, 30, 50 % oder eine eigene Zahl, oder aus. Beides zusammen geht auch: Was zuerst kommt, beendet die
  Position („bei −10 % oder +20 % alles in USDC“). Es zählt das ganze Ergebnis der Position, wie es auf ihrer Karte steht: Kurse, Gebühren,
  Rewards, alle Rebalances, Gas und Tauschkosten. Der bisherige Schutz schaut nur auf den Kurs eines Tokens.
- **Ab wann:** ab Beginn der Position oder „Ab jetzt“. Positionen von vor 1.68.0 können beim Beginn ungenau sein, dann „Ab jetzt“. Das Formular
  zeigt den Stand jetzt und nimmt keine Grenze an, die schon überschritten ist.
- **Beim Auslösen:** Er löst die Position auf und tauscht alles in den Stablecoin des Paars, ohne einen im Paar in USDC (bzw. den Dollar-Token
  der Chain). Ist dieser Dollar-Token selbst unter 0,97 $ gefallen (Stablecoin-Wächter), tauscht er nicht hinein: Beide Token bleiben im Wallet. Danach
  stellt der Bot die Position nicht mehr neu auf. Kosten: Gas und die Tauschgebühr, im Formular vorher geschätzt.
- **Kein Fehlalarm:** Die Grenze muss bei zwei Prüfungen mit mindestens 30 Sekunden Abstand gelten; solange stellt der Bot die Position nicht neu auf (er fragt den Schutz direkt vor jedem Rebalance). Während eines
  Rebalances und ohne aktuellen Wert zählt er nicht. Einen sicheren Schutz gibt es nicht: Fällt der Kurs in Minuten, ist der Verlust größer als die Grenze.

### Was noch nie mit echtem Geld lief (ab 1.70.2)

Perps, Funding-Carry, der Umzug auf eine andere Chain, der Kauf bei Händlern auf Solana und der HLP-Vault sind an den echten Diensten geprüft, soweit das ohne Geld geht (Unterschriften,
Angebote, Simulationen, Forks). Bis eine davon in deiner App einmal geklappt hat, steht dort, wo das Geld hineingeht, ein gelber Hinweis mit einem Vorschlag für den ersten kleinen Versuch.

### Erledigte Bots (ab 1.70.2)

Ausgelöste Orders und ein Schutz, der ausgelöst hat, zählen nicht mehr als „an“ („8 von 8 Bots an · 5 erledigt“). Ihre Karten sind kurz, „Was er tat“ klappt die Einzelheiten auf,
„Bearbeiten“ startet sie neu.

### Stablecoin-Wächter (ab 1.69.0)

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

### Korb-Sparplan: mehrere Token in einem Kauf (ab 1.70.0)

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
- **Verkaufen (ab 2.2.0, auch beim Sparplan auf einen Token):** Der Knopf auf der Seite des Bots verkauft alles oder einen Teil (25, 50, 75 % oder ein eigener Anteil) zurück in den Token, mit dem
  er bezahlt. Einzelne Token lassen sich abwählen. Vorher steht groß da, was der Verkauf kostet, je Token was du bekommst, und der Gewinn oder Verlust gegenüber den Käufen. Verkauft wird nur, was
  dieser Sparplan gekauft hat und noch frei im Wallet liegt. Kostet ein Token zu viel, bleibt er liegen. Beim Verkauf von allem schaltest du den Sparplan im selben Fenster ab, wenn du willst.
- Alle Token eines Korbs liegen auf **einer Chain**. Die größte Auswahl hat Solana. Wechselst du die Chain, bleiben die Token, die es dort auch gibt.
- Kaufgrenze und „Mehr bei Rücksetzern“ gibt es nur für einen einzelnen Token.

### Geld arbeitet bis zum Kauf (ab 2.3.0)

Was auf die nächsten Käufe eines Sparplans wartet (oder das Geld einer Kauf-Order), liegt sonst ohne Zinsen im Wallet. Mit dem Schalter **„Geld arbeitet bis zum Kauf“** legt der Bot es in einen großen Vault und holt es
zum Kauf wieder heraus, im selben Durchlauf.

- **Einschalten:** im Formular des Bots oder auf seiner Seite mit „Arbeiten lassen …“. **Vorher steht groß da, was es kostet und bringt:** das Gas für Ein- und Auszahlen, die Zinsen bis das Geld aufgebraucht ist (höchstens für ein Jahr gerechnet), der Vault, sein Zins und
  seine Größe. Lohnt es sich nicht, sagt die App das und lässt das Geld im Wallet.
- **Welche Vaults:** nur ab 5 Mio. $, mit mindestens 14 Tagen Verlauf und ohne Gebühr beim Ein- und Auszahlen; auf Solana Jupiter Lend. Er wechselt nur, wenn ein anderer deutlich mehr zahlt und das das Gas wert ist.
- **Wie viel:** alles, was frei ist, oder höchstens der Betrag, den du bei „Höchstens im Vault“ einträgst. Was andere Bots zum Zahlen brauchen, bleibt im Wallet. Neues Geld legt er erst weg, wenn es einen Tag da liegt.
- **Zurückholen:** „Zurück ins Wallet holen“ auf der Seite des Bots holt alles sofort und schaltet es aus. Was das Gas kostet, steht vorher groß da.
- **Risiko:** Ein Vault ist ein fremder Vertrag und kann Fehler haben. Ist sein Geld gerade ganz verliehen, zahlt er nicht sofort aus: Dann wartet der Kauf und behält seinen Termin. Der Zins schwankt.
- Im Testmodus legt er nichts weg; bei „Vorher fragen“ fragt er auch vor dem Einzahlen.

### Sparplan auf ETFs und Aktien (ab 1.67.0)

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

### Sparplan, Kurs-Order, Gas-Wächter und Zins-Optimierer auf Solana (ab 1.61.0)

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

### Pool-Wechsler: der bessere Pool desselben Paars (ab 1.56.0)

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
- **Preis des neuen Pools (ab 2.3.3, auch auf Solana):** Liegt er neben dem Markt, kennt gerade niemand einen Marktpreis oder
  ist der Pool der einzige Markt eines Tokens, zieht er dorthin nicht um; die Notiz des Bots nennt den Grund.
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
  Gebühren zählen zu den Kosten. Käme drüben zu wenig an (mehr als 2 % und 1 $ Verlust bei 0,5 % Slippage), schickt der Bot ab 2.3.3 nichts. **Vor dem Auflösen** prüft er den Weg: Jeder Token der Position findet seinen Gegenpart
  im neuen Pool (WETH → WETH, WBTC → cbBTC, USDC.e → USDC), die Wallet hat dort Gas für die neue Position, und Relay
  nennt für beide Token einen Weg mit seinen Gebühren. Dann löst er auf und schickt jeden Token einzeln mit Relay
  hinüber (nur, was das Auflösen ausgezahlt hat); erst wenn beide angekommen sind, legt er die neue Position an.
  Endet die App mitten im Senden, sieht er am Guthaben, ob es rausging, und schickt nichts doppelt. Gibt Relay einen
  Token zurück oder nimmt ihn nach fünf Versuchen nicht, bleibt er auf der alten Chain im Wallet (du bekommst eine
  Meldung); kommt gar nichts hinüber, legt er die Position wieder im alten Pool an. WETH gibt Relay als ETH zurück: Der
  Bot wartet, bis es da ist, und wandelt es wieder in WETH um (ab 1.65.0).

Die APR des Pool-Finders ist der Durchschnitt aller Positionen eines Pools, nicht die deiner Range: Ein Umzug bringt im
Schnitt mehr, nicht in jeder Woche.

### Funding-Carry: Funding auf Hyperliquid (ab 1.54.0)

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

### Portfolio-Trader: alle Chains (ab 1.26.0)

Du weist ihm ein Budget zu, er verteilt es selbst auf die gewählten Coins und Chains:

- **Regel** (`src/trading/portfolio.ts`): Jeder Coin bekommt einen Anteil des Budgets und hält davon so viel, wie
  sein Tagesschluss über seinen Durchschnitten von 40, 80 und 160 Tagen liegt (über allen dreien: der ganze Anteil,
  über zweien: zwei Drittel, unter allen: nichts, das Geld bleibt in Stablecoins). „Ruhig“ nimmt weniger von Coins,
  die stark schwanken. Kleine Abweichungen (unter einem Viertel des gleichen Anteils) lässt er, das spart Gebühren.
- **Plan (ab 2.1.1):** Oben auf seiner Seite steht, was er gerade tut („Abwarten: Alle 9 Coins sind im Abwärtstrend, das Geld bleibt in Dollar“), bei welchem Tagesschluss er welchen Coin für wie viel
  kauft, wann er verkauft, was das freie Geld bis dahin bringt und wann er das nächste Mal rechnet. Die Kurse gelten genau für den nächsten Tagesschluss und danach ungefähr (die Durchschnitte wandern mit).
  Käufe unter 10 $ lässt er aus; die Karte nennt dann den Coin und den Grund.
- **Wochen ohne Trade sind normal.** Er rechnet einmal am Tag und handelt nur, wenn ein Trend dreht. Beispiel mit echten Kursen (9 Coins, 1.000 $, „Normal“): bis zum 14.11.2026 verkaufte er alles, danach
  kaufte er bis zum 26.12.2026 nur zweimal (HYPE und AAVE). Wer die 9 Coins stattdessen seit dem 13.11. gehalten hätte, lag 18 % im Minus; den Anstieg von 8 % seit dem 11.12. hat er dafür fast ganz verpasst.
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
  bekommen hat, bleibt dort seins (`PortfolioBook.spots`). Andere Stablecoins des Wallets fasst er nicht an. **Ab 2.3.3** prüft
  er vorher, was die Bridge kostet: bei mehr als 2 % und 1 $ Verlust (bei 0,5 % Slippage) schickt er nichts.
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

### Lern-Trader nach Marktzyklen (ab 1.70.0)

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
- **Plan (ab 2.1.1):** Oben auf seiner Seite steht, ob er abwartet oder dabei ist und bei welchem Tagesschluss von Coin und Bitcoin er kauft bzw. verkauft. Er handelt selten: bei großen Coins etwa drei Käufe
  im Jahr. Mit den alten „bekannten Einstiegen“ handelt er oft gar nicht, weil keiner nach Kosten etwas bringt; dann sagt der Plan das und bietet das Umstellen an.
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

### Lern-Trader mit bekannten Einstiegen (ab 1.25.0, bis 1.69.0 der einzige Weg)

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
  Netz ab, z. B. nachts im Flugmodus. **Ab 2.3.2** gilt das auch, wenn von einem Dienst (Hyperliquid, Merkl, Relay,
  KyberSwap, Jupiter) gar nichts kommt, während die Chain antwortet: Auf Android zählte das bis 2.3.1 als Fehler.
  **Ab 2.3.3** auch dort, wo die App den Fehler in eigene Worte fasst („Kein Weg zum Tauschen“, „Anlegen ging nicht“); bis 2.3.2
  zählte er dann doch.
- **Kein Tausch ohne Prüfung (ab 2.3.3):** Fehlt ein Dollarkurs und lässt sich auch nicht nachrechnen, was ein Tausch verliert (der
  Dienst schweigt, oder der Betrag ist zu klein für eine Probe), tauscht kein Bot. Schweigt nur der Dienst, versucht er es später
  noch einmal. Das Formular sagt vorher „So kauft der Bot nicht“.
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
und setze die Limits klein. Alle Bots laufen nur, solange der
„Bot im Hintergrund“ an ist; ist er aus, steht das auf jeder Bot-Seite, mit Knopf zum Einschalten. Kurs-Orders prüfen
dann etwa jede Minute, im Tiefschlaf von Android auch seltener. Ein Stop-Loss ersetzt deshalb keine Order an einer Börse: Bei einem schnellen
Kurssturz verkauft er unter dem Auslösepreis.

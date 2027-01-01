# Pools und Vaults finden

[Zurück zur Übersicht](../README.md)

## Pool-Finder (ab 1.3.0, überarbeitet in 1.4.0, 1.8.0, 1.14.0, 1.18.0, 1.20.0, 1.23.0, 1.24.0, 1.31.0, 1.33.0, 1.35.0, 1.44.0, 1.60.0, 1.66.1 bis 1.66.3, 2.1.1, 2.3.0, 2.3.1 und 2.3.3)

**Neu in 2.4.0: Byreal und PancakeSwap auf Solana.** Ihre Pools stehen im Pool-Finder wie die von Raydium, der Bot kann sie verwalten. Was dabei anders ist: [Solana](solana.md). Ab 10.000 $ sind es im Januar 2027 rund 40 bei Byreal und 20 bei PancakeSwap; die Nachahmer, die bei PancakeSwap oben stehen („USDT“ mit fremden Buchstaben), lässt die App weg.

**Neu in 2.3.3: gut doppelt so viele Pools, auch gegen Franken, Pfund und Yen, und kein Geld mehr, das es nicht gibt.**
- **Die Pools kommen jetzt von den DEXen selbst.** Bisher ging die Suche von Token aus, die die App kennt. Jetzt liest das Programm in den Verträgen jedes DEX nach, welche Pools es dort gibt und wie viel darin liegt, auf Solana in den
  Listen von Orca, Raydium und Meteora. Im letzten Probelauf (01.01.2027) waren das 8.376 Pools auf den EVM-Chains (vorher 4.182) und 2.538 auf Solana (vorher 533).
- **„Was auf jeder Chain gefunden wurde“** steht aufklappbar unter der Liste: wie viele Pools ab 1.000 $ das Programm je Chain fand, wie viele davon in der Liste stehen und warum die übrigen fehlen. Meistens kennt niemand einen der beiden Token.
- **Neue DEXe:** CommunityV3 auf Ethereum (vor allem Ondo-Aktien), Agni auf Mantle, das alte Aerodrome auf Base und das alte Velodrome auf OP Mainnet, Ink und Unichain, dazu Uniswap auf HyperEVM und Arc und SushiSwap auf der Robinhood Chain.
  Was die App dort kann und worauf du achten musst, steht unter [DEXe](dexe.md).
- **Fremde Währungen:** Die Gruppe **Stables** kennt Coins in 25 Währungen (Euro, Franken, Pfund, Yen, Real, Peso …), mit einer Auswahl über der Liste. Ihr Kurs kommt aus den Wechselkursen von Chainlink, ob der Coin echt ist, sagt seine Adresse.
- **Adresse von Solana einfügen:** Die Suche nimmt jetzt auch die Adresse eines Pools oder Token auf Solana. Die App fragt Orca, Raydium und Meteora (ab 2.4.0 auch Byreal und PancakeSwap) direkt und sagt, wenn sie nichts findet, warum.
- **Leere Pools sind weg.** Fremde Listen zeigen manchmal noch Geld und hohe APR für einen Pool, den alle verlassen haben („237 % APR“ bei 0 $). Was die Chain als leer kennt, zeigt die App nicht mehr. Fügst du seine Adresse in die Suche ein, sagt sie dir, dass dort kaum Geld liegt.
- **Erfundenes Geld ist weg.** Manche Quellen nennen für einen Pool ein Vielfaches dessen, was darin liegt (474.000 statt 559 $). Behauptet eine Quelle mehr als das Dreifache, glaubt die App ihr nicht mehr, sondern der Chain.
- **Verlassene Pools sind weg.** Steht der Kurs eines Pools mehr als doppelt so hoch oder nur halb so hoch wie am Markt und handelt dort niemand, verliert jeder, der einzahlt, den Unterschied an den Ersten, der es bemerkt. Solche Pools kommen nicht mehr in die Liste.
- **Kurse nur noch von Pools mit Geld auf beiden Seiten.** Liegt in einem Pool fast nur einer der beiden Token, sagt sein Kurs wenig, auch wenn der Pool groß aussieht. Ein Aktien-Token stand deshalb mit 7,41 $ statt 46,88 $ da.
- **Was ein Dollar ist, sagt die Adresse, nicht der Name.** Auf Ethereum heißt seit einer Umbenennung ein Coin „FRAX“, der 0,24 $ wert ist (früher FXS). Die App rechnete ihn wie den alten Dollar-Coin gleichen Namens mit 1 $: Guthaben zu hoch, und ein Verkauf fehlte in der
  Steuer-Übersicht. Hattest du ihn in der Wallet, sinkt die Anzeige mit dem Update auf den richtigen Wert. Dasselbe gilt für Dollar-Coins, die ihren Kurs verloren haben (deUSD, sUSD, USDX …).
- **Vollständig ist die Liste trotzdem nicht:** Pools anderer Bauart (V2, Curve, PancakeSwap Infinity, Liquidity Book) kann der Bot nicht verwalten, und einen DEX, den die App nicht kennt, findet sie nur über die Adresse eines Pools.

**Neu in 2.3.1: Zahlen und Token, auf die du dich verlassen kannst.**
- **Nicht geprüfte Token auf Solana:** Auf Solana kann jeder einen Token „BTC“ nennen. Hat Jupiter einen Token des Pools nicht geprüft, steht das gelb auf der Karte („BTC ist bei Jupiter nicht geprüft“) und noch einmal im Formular vor dem
  Einzahlen, mit dem Anfang und Ende seiner Adresse. Vergleiche sie, bevor du einzahlst.
- **Nachahmer auf den anderen Chains:** Dasselbe steht jetzt an Pools, deren Token wie ein bekannter Coin heißt, aber in keiner Liste der App vorkommt („USDC steht in keiner Token-Liste der App“). Am 30.12.2026 traf das 13 Pools, darunter
  einen „USDC“ auf Ethereum und zwei „USDT“ auf Base, die nichts wert sind. Bei einem unbekannten, aber echten Token (etwa einer neuen Brücke) kommt der Hinweis auch: Dann hilft der Vergleich der Adresse mit der Seite des Coins.
- **Kein falsches Logo:** Solche Token tragen nicht mehr das Logo des echten Coins, sondern ein Fragezeichen oder ihr eigenes Bild, auch in Wallet und Tausch.
- **Kauf eines unbekannten Token per Adresse:** Vor dem Tausch steht jetzt da, dass ihn keine Liste der App kennt, mit seiner Adresse und dem, was der Prüfdienst GoPlus findet. Ist er laut GoPlus eine Fälschung oder lässt er sich nicht
  wieder verkaufen, kauft die App ihn nicht und nennt die Adresse des echten. Bisher prüfte sie das nur beim Anlegen einer Position, und Fälschungen erkannte sie auch dort nicht.
- **Kein falscher Dollar:** Ein Token, der sich „USDC“ nennt, aber in keiner Liste der App steht, zählt in Wallet und Positionen nicht mehr als 1 $, nur weil er so heißt. Er zählt, was seine Pools hergeben.
- **Der Positions-Schutz verkauft nie in eine Fälschung:** Ist der andere Token des Paars nur ein Nachahmer („USDC“ aus keiner Liste), löst er die Position auf, tauscht aber nichts. Als Ziel für „alles in Dollar“ bietet die App
  dann den echten USDC der Chain an. Auch der Stablecoin-Wächter tauscht nicht in so einen Token, er meldet sich stattdessen bei dir. Und der Pool-Wechsler zieht auf eine andere Chain nur in Pools, deren Token beide bekannt sind.
- **Beim Auflösen und Verringern** steht ein Token, den keine Liste kennt, mit seiner Adresse in der Auswahl, und beim Wählen erscheint eine Warnung. Vorher konnten dort zwei gleich aussehende „USDC“ stehen.
- **Endergebnis ohne Dollar-Kurs:** Eine aufgelöste Position, deren Token keinen Dollar-Kurs haben, zeigt jetzt ihr wirkliches Ergebnis. Bisher stand dort der letzte aufgezeichnete Wert, bei jungen Positionen also 0.
- **Keine erfundene APR mehr:** Liegt am Kurs eines Pools gerade kein Geld, stand auf der Karte für jede Range dieselbe riesige Zahl. Jetzt steht dort „gerade keine Liquidität am Kurs, deshalb keine APR“.
- **Gleiche APR in Liste und Karte,** und die Gebühr ist die, die der Pool selbst nennt (auch winzige, etwa 0,0005 %).
- **Kein Pool mit erfundenen Milliarden** mehr oben, wenn du nach TVL sortierst.
- **Eine Pool-Nummer von Uniswap V4** in der Suche findet den Pool auch dann, wenn ihn kein Kursdienst kennt.
- **Mehr bekannte Token** in Tausch und Suche, zum Beispiel BTCB, stETH, rETH, LBTC und sUSDe.
- **Ohne Netz bleibt das Handy ruhig:** Die Seite „ETFs, Aktien“ suchte ohne Verbindung pausenlos weiter und kostete Akku. Jetzt fragt sie nach einer Minute wieder. Auch die Token der Bridge kommen nach einer Störung von selbst nach.
- **Wallet entfernen und Sicherung zurückholen:** Die App zeigt jetzt, dass sie es gerade tut, und braucht dafür höchstens etwa 13 Sekunden. Vorher wartete sie still auf den laufenden Durchgang des Bots; wer sie dann schloss, hielt den
  Schlüssel für gelöscht, obwohl er noch da war.
- **Lange Pool-Liste:** Beim Aktualisieren zeichnete die App die ganze Liste mit jeder Antwort einer Quelle neu, 5- bis 8-mal direkt hintereinander; bei vielen Pools nahm sie so lange keinen Tipp an. Jetzt fasst sie zusammen, was hereinkommt.
- **„25 % / 50 % / Max“ beim Gas-Coin:** Antwortet die Chain nicht, steht das jetzt da. Und wechselst du den Token, bleibt nie der Betrag des vorigen stehen, auch nicht beim Senden.
- **„Mit einem anderen Token bezahlen“:** Wer dort einen Betrag eintippte und wieder „Keinen“ wählte, bekam trotzdem einen Tausch angeboten, mit dem ersten Token der Liste. Das ist behoben.
- **Schmale Handys:** Große Beträge auf Fonds- und Aktienkarten und im Tausch werden nicht mehr abgeschnitten.

**Neu in 2.3.0: viel mehr Pools auf ETFs, Aktien und Metalle, und du wählst, womit ein Pool bezahlt.**
- **Eigenes Pool-Verzeichnis:** Bisher zeigte die App, was drei fremde Listen nannten, und denen fehlen gerade die neuen Pools auf Fonds und Aktien. Jetzt sucht ein Programm mehrmals am Tag selbst: jeden Token auf einen Fonds, eine Aktie
  oder ein Metall bei zwei Kursdiensten, in den Verträgen der DEXe und in den Aufzeichnungen der Chains. Jeder Pool wird auf seiner Chain nachgesehen (richtiger DEX, Gebühr, Hook), bevor er in die Liste kommt. Dabei sind zum Beispiel
  wSPYx/USDG und die anderen gewrappten xStocks auf Ink.
- **Neue Fonds und Aktien kommen von selbst dazu:** Gibt ein bekannter Emittent (Ondo, xStocks, Coinbase, Robinhood, bStocks und andere) einen neuen Token aus und bekommt der einen Pool, nimmt die App ihn ohne Update auf. An der Karte unter
  „ETFs, Aktien“ steht dann „Neu seit dem letzten Update der App“: Kaufen und Pools ansehen geht sofort, die Bots kaufen ihn erst nach dem nächsten Update. Token, die nur so heißen wie ein Fonds, nimmt die App nicht auf.
- **Auch Pools, in denen gerade niemand handelt:** Kursdienste streichen einen Pool nach ein bis zwei Tagen ohne Tausch, am Wochenende trifft das viele Aktien-Pools. Die App fragt die Verträge der DEXe selbst und liest auf der Chain, was im
  Pool liegt. So stehen auch die Pools auf X Layer (wTSLAx, wNVDAx, wSPCXx) und Mantle (wSPYx, wQQQx) in der Liste. Die APR ist dort oft 0 %, bis wieder gehandelt wird.
- **Umsatz und TVL** dieser Pools sind die der letzten 24 Stunden; die Range-Felder rechnet die App weiter selbst aus dem Pool.
- **„Alle · Nur Gebühren · Mit Farming-Token“** über der Liste: Bei „Nur Gebühren“ verdienst du die beiden Token des Pools, bei „Mit Farming-Token“ bekommst du dafür (auch) einen Token des DEX, etwa AERO oder CAKE, der im Kurs schwankt. Unter
  den Range-Feldern steht an jeder Zeile, was es ist. Die Auswahl gibt es auch unter „ETFs, Aktien“ bei „Pools nach APR“.
- **Ein Pool fehlt trotzdem?** Tippe seine Adresse oder „SPYx Ink“ in die Suche: Die App fragt live nach und prüft ihn auf der Chain. Kann der Bot ihn nicht verwalten, steht da, warum.
- **Was der Bot nicht verwalten kann,** steht bei einer Suche und in den Gruppen für ETFs, Aktien und Metalle unter der Liste, mit Grund: V2-Pools (keine Range), DEXe ohne Range wie Metric, Hooks, die beim Ein- und Auszahlen mitreden oder
  mehr als 3 % kosten. Antippen öffnet die Seite des Pools.
- **„Alle Pools“ an jedem Fonds** (unter „ETFs, Aktien“) zeigt jetzt die Pools aller Chains, auf denen es den Token gibt, vorher nur die der größten.
- **Alandale (HyperEVM):** Die Karte zeigte bis zu 27 % aus Gebühren, die dort ganz an die Wähler gehen. Jetzt liest die App bei jedem DEX dieser Art am Pool, wie viel den Positionen bleibt.

**Neu in 2.1.1: die APR je Range steht direkt in der Liste.**
- **Ohne Aufklappen:** Jede Zeile zeigt vier Felder, ±0,5 %, ±1,5 %, ±3,5 % und ±10 %, und in jedem die APR, die eine neue Position von 1.000 $ mit dieser Range bekommt, solange der Preis darin bleibt. Zahlt der Pool Rewards und Gebühren,
  steht da der bessere Weg (gestakt, in der Farm oder ohne Staken), der gewählte Weg steht darunter.
- **„Pool-Schnitt“** daneben ist die APR der Quelle über alle Positionen im Pool. Sie sagt, wie viel der Pool verteilt, nicht, was du bekommst.
- **Chain und DEX getrennt wählen:** Über der Liste stehen zwei Auswahlfelder mit Logo, „Alle Chains“ und „Alle DEXe“. Beide gelten zusammen (zum Beispiel PancakeSwap V3 auf Base), auch unter „ETFs, Aktien“ bei „Pools nach APR“.
- **Beim Anlegen** steht die APR unter jeder Range-Taste, gerechnet mit dem Betrag, den du eingetragen hast, auch bei Orca, Raydium und Meteora.
- **Fables** zeigt eine Zahl für jede Range („bis zu …“): Dort zählt jeder Dollar in der Range gleich viel, und die Fee Credits deiner Wallet begrenzen die Auszahlung.
- Kann die App die Liquidität am Preis gerade nicht lesen, steht das in der Zeile, statt einer Zahl. Sie versucht es nach 45 Sekunden von selbst noch einmal, danach immer seltener, und was sie schon gelesen hat, bleibt bis zu einer
  halben Stunde stehen.
- **Orca zeigt bei manchen Pools eine Warnung.** Sie heißt nur, dass Orca einen der beiden Token selbst nicht eingestuft hat, und trifft auch echte wie TAO, LINK, UNI oder AAVE. Bis 2.3.2 ließ die App dort nichts anlegen; jetzt geht es, und das Formular sagt es
  dazu. Ob ein Token echt ist, prüft die App weiter bei Jupiter: Ungeprüfte nennt sie gelb.
- **Splash-Pools von Orca** haben keine Range, jede Position gilt dort für alle Preise. Das steht gelb auf der Karte, und „Im Bot anlegen“ fehlt.
- **Vaults:** Die APY steht neben dem Namen, darunter Protokoll und Chain in ganzer Länge, dann TVL, Art und Ø 30 Tage.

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
  **Ab 2.3.3** zählt der Pool selbst dabei nicht mehr mit. Kennt die App gerade keinen Marktpreis, sagt sie auch das und warnt
  (vorher fiel der Vergleich still weg). Ist der Pool der einzige brauchbare Markt eines Tokens, steht das als Hinweis da:
  Niemand kann seinen Preis bestätigen. Pools, die jemand leer gekauft hat (einer der beiden Token ist ganz weg), nimmt die
  App nicht mehr an und führt sie nicht mehr im Verzeichnis.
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
  die DEXe, die später kamen, siehe ihre Abschnitte; QuickSwap V3 kommt ab 1.60.0 über GeckoTerminal; die alten Pools von
  Aerodrome und Velodrome ab 2.3.3). V4-Pools mit Hook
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

## Vaults („Finden“ → „Vaults“, ab 1.10.0)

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
  30-Tage-Schnitt, mal TVL und Dauer der Daten), APY, Ø 30 Tage, nur Zinsen (ohne Rewards) oder TVL, jeweils **hoch → niedrig oder
  niedrig → hoch** (Pfeil-Knopf oder zweites Tippen auf die Sortierung). Mindest-TVL im Filter neben der Suche (ab 1.14.1 Standard „jede TVL“, wählbar ab 1, 10 oder 100 Mio. $).
- **Jeder Vault** als Karte: Token-Logo mit Chain, Name und Art, Protokoll mit Logo, APY groß, Balken Zinsen und Rewards,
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
- **Kosten des Vaults:** Manche Vaults behalten beim Einzahlen und beim Abheben einen Teil (am 26.12.2026 waren es 7 von 194, alle von IPOR Fusion, bis 2,5 % für einmal rein und raus). Die App fragt den Vault
  danach und zeigt es groß, bevor du einen Betrag eintippst, mit der Zeit, bis es wieder verdient ist. Vor dem Abheben steht der Betrag noch einmal da.
- **„Verlauf“** (ab 1.11.0): APY und TVL des Vaults über die Zeit, wie bei den Pools.

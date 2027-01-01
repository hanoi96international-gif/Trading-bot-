# Finden wir alle Pools der Fonds- und Aktien-Token?

Auftrag des Nutzers vom 27.12.2026: „Ich habe immer noch das Gefühl das nicht alle Pools gefunden werden und die apr immer noch nicht passen / Gerade bei den DEX tradebaren etf Token gibt es mehr / Mehr spy Pools
oder wrapped sky zum Beispiel / Mehr Pools wie wspyx/usdg Pool auf ink“. Er hatte recht. Diese Seite sagt, was fehlte, warum, was die App jetzt tut und **wo auch das neue Verfahren blind ist**: Nie „vollständig“ melden.

## Was fehlte (27.12.2026, Stand 2.2.0)

`dexscreener-alle.ts` fragt DexScreener nach jedem Token auf Fonds, Aktien, Metalle und Rohstoffe der App (1.471 Verträge, etwa 6 min), `vergleichen.ts` hält die Liste des Pool-Finders dagegen und liest jeden fehlenden Pool auf
seiner Chain. **342 Pools, die der Bot verwalten könnte, standen nicht in der App.** Die Gründe:
- **DefiLlama kennt sie nicht** oder erst ab 10.000 $; auf Ink und der Robinhood Chain betrifft das die meisten Aktien-Pools.
- **DexScreener nennt je Token nur 30 Pools.** Bei 34 Token (SPY, NVDA, TSLA, USDG-Paare …) fiel der Rest weg.
- **Der Katalog war eine Momentaufnahme** (`RWA_POOLS`, erzeugt am 23.12.): Neue Pools kamen erst mit dem nächsten Release.

## Was die App jetzt tut

Eine GitHub Action (`pool-verzeichnis.yml`, mehrmals am Tag, siehe „Wie oft es läuft“) stellt ein Verzeichnis zusammen und legt es auf den Zweig `pool-daten`; die App liest es höchstens alle 30 Minuten. Mehrere Wege, weil jeder einzelne Lücken hat:
1. DexScreener nach jedem Token.
2. Die Factory jedes DEX nach jedem Paar und jeder Gebührenstufe (findet, was DexScreener bei 30 abschneidet), seit dem 27.12.2026 mittags für **alle** Token mit den üblichen Gegenstücken ihrer Chain (siehe „Pools ohne Handel“).
3. Die Logs der Chains: `PoolCreated` und `Initialize` seit dem letzten Lauf (findet neue Pools und die Schlüssel von Uniswap V4).
4. GeckoTerminal für die abgeschnittenen Token.
5. Die übliche Liste der App (DefiLlama, KyberSwap, Merkl, Gauges).

Jeder Pool wird auf seiner Chain geprüft, bevor er hineinkommt: gehört er zum DEX, wie hoch ist die Gebühr, wie viel davon bleibt den Positionen, was macht sein Hook. Was der Bot nicht verwalten kann, steht trotzdem in der App,
mit dem Grund. Sucht jemand einen Pool, den auch das Verzeichnis nicht kennt (Adresse oder „Token Chain“), sieht die App selbst nach.

Lauf vom 27.12.2026, 08:15 UTC (21 Minuten): **3.012 Pools, davon 863 mit Fonds, Aktie oder Metall** (Robinhood 396, BNB 180, Base 137, Ethereum 77, X Layer 23, Ink 19, HyperEVM 18, Arbitrum 6, Mantle 4, Avalanche 3, Polygon 1),
728 nicht verwaltbare mit Grund, 413 Pools auf Solana von 335 Token. 81 Pools mit einem Token auf den S&P 500, dazu 29 nicht verwaltbare und 3 auf Solana. wSPYx/USDG auf Ink gibt es zweimal, bei Uniswap V4 und V3. Von den 342
fehlenden blieben 19, fast alle Meme-Coins ohne Handel oder mit mehr als 3 % Gebühr.

## Pools ohne Handel (27.12.2026 mittags)

DexScreener streicht einen Pool, in dem ein bis zwei Tage niemand gehandelt hat, egal wie viel darin liegt, und kennt X Layer nicht. Aufgefallen an wSPYx auf Mantle: leere Antwort, im Pool lagen 71 wSPYx und 54.381 USDC. Am Wochenende und an Feiertagen trifft
das viele Aktien-Pools (SQQQon/USDT auf BNB Chain: letzter Handel vor 65 Stunden). Den Factorys selbst gestellt, dauert die Frage nach allen 1.562 Token mit bis zu 8 Gegenstücken 2 bis 24 Sekunden je Chain. Gegen das Verzeichnis vom Morgen fehlten **90 Pools** mit
mindestens 500 $ auf der Gegenseite (Robinhood 25, X Layer 18, BNB 14, Base 12, Ethereum 9, Mantle 6, HyperEVM 3, Arbitrum 2, Polygon 1), einige davon wohl nur, weil ihr Token erst danach in die Listen kam (MEITUANB, KUAISHOUB, GIGADEVB).
- Was darin liegt, sagt die Chain (`PoolPurse`: Guthaben des Pools mal Kurs; der eigene Kurs eines Pools zählt nie mehr als der Markt), den Umsatz GeckoTerminal, das auch stille Pools kennt (30 je Abfrage).
- V4-Pools teilen sich einen Vertrag: Was darin liegt, sagt GeckoTerminal; kennt es den Pool nicht, zählt seit dem 29.12.2026 die Chain (nächster Abschnitt).
- Fügt jemand eine Adresse ein, die DexScreener nicht kennt, sieht die App auf allen Chains selbst nach.
- **Gegenstücke:** Gefragt wird jeder Token gegen alle Dollar-Token, die die App auf der Chain kennt, ihre eigene Münze, die gängigen Coins und was im letzten Lauf oft Gegenstück war (`partnersOn`). Zuerst fehlte USDT auf BNB Chain, und
  mit ihm SQQQon und viele andere: Die Liste stammte aus den Pools, die schon bekannt waren.
- **Ein stummer Knoten hieß „kein Pool“:** `poolsOfPair` schluckte jeden Fehler. Jetzt wirft es, das Paar wird nach 5, 20 und 45 Sekunden noch einmal gefragt, und was dann noch schweigt, steht als Zahl im Protokoll.
- **Erster ganzer Lauf mit der langen Liste der Gegenstücke** (27.12.2026 nachmittags, in der Sandbox, 42 Minuten): 3.251 Pools, davon 1.065 mit Fonds, Aktie oder Metall. Gegen das Verzeichnis vom Morgen 206 Pools mit Fonds, Aktie oder Metall mehr: XAUt/USDT auf Ethereum
  (1,9 und 1,4 Mio. $), wTSLAx, wNVDAx und wSPCXx auf X Layer (je 1,3 bis 1,4 Mio. $), GOOGLB/USDT auf BNB Chain (850 Tsd. $). Die Probeläufe auf GitHub vorher (2.987 und 2.997 Pools) hatten noch die kurze Liste.
- **99 Pools antwortete der Knoten beim Nachsehen nicht.** Seitdem fragt das Programm stumme Pools zweimal nach, langsamer, und nennt sie im Protokoll je Chain.
- **Ein Knoten kann minutenlang ausfallen:** Im Probelauf auf GitHub am 27.12.2026 (15:43 UTC, ohne Vorgänger) antwortete der von Robinhood Chain für 681 Pools nicht, das Verzeichnis hatte nur 593 statt rund 1.080 Pools mit Fonds. Jetzt fragt das Programm bei vielen stummen Pools nach 3, 5 und
  10 Minuten noch einmal. Läufe mit Vorgänger behalten ohnehin, was sie wissen.
- **DexScreener verzählt sich beim Geld in manchen Pools:** GMEc, UBERc und CRWVc auf Base (je 210 Tsd. $) fehlten auch im nächsten Lauf, in dem alles antwortete. DexScreener nannte für sie 158 bis 323 $, also fielen sie als „fast leer“ weg (der Besitzer nimmt stündlich alles heraus und legt es
  wieder hinein; bei den Kursen war das seit dem 22.12.2026 bekannt, `withReserves`). Auch andere Pools trifft es (cbZEC/USDC: 423 Tsd. $ genannt, 1,63 Mio. $ darin), und mit dem Bestand ist die APR falsch. Jetzt entscheidet bei jedem Pool mit eigenem Vertrag die Chain über die Mengen (`withHeld`), DexScreener nur über Umsatz und Kurse. **Lehre: Fehlt etwas, bis zur einzelnen Zahl nachsehen;
  „der Knoten war überlastet“ klang plausibel und war falsch.**
- **Wessen Gegenstück keinen Kurs hat,** zählt jetzt nach dem Fonds darin (SPYB gegen einen Coin ohne Kurs, 481 Tsd. $, fiel sonst weg, sobald einen Tag niemand handelte).
- **Schweigt GeckoTerminal** (429), behält ein stiller V4-Pool die Zahlen des letzten Laufs, solange die Chain noch Liquidität darin sieht; das Protokoll nennt, wie viele. Nach oben berichtigt die Chain nur, wenn die App beide Token kennt: Sonst wurde ein Pool aus zwei Fantasie-Coins 524 Milliarden Dollar schwer.
- **Letzter ganzer Lauf vor dem Release** (27.12.2026 abends, 30 Minuten): 3.244 Pools, davon 1.056 mit Fonds, Aktie oder Metall, bei DexScreener keine Abfrage ohne Antwort. 85 Pools auf den S&P 500, 17 mit Fonds auf Ink. Von Lauf zu Lauf wechseln etwa 15 bis 20 Pools; die weggefallenen sind einzeln
  angesehen: fast leer, zu teurer Hook, oder geplündert (wMSTRx/USDG auf Ink steht am untersten Preis ohne Liquidität, obwohl noch Token darin liegen: zu Recht draußen).
- **Pools mit erfundenem Preis:** 47 Aktien von Coinbase hatten nur einen Pool gegen einen Token, den niemand kennt („VV“): 0,12 Aktien gegen 7.000 VV, angeblich 7.677 $. Das Verzeichnis hätte sie als „neu, handelbar“ gemeldet. Kennt die App nur einen der beiden Token, muss er im Pool
  etwa so viel kosten wie anderswo (`fairlyPriced`, höchstens Faktor 2), sonst zählt der Pool nicht; ein neuer Token braucht einen Pool gegen einen bekannten (`poolSide` in `screener.ts`, dieselbe Regel wie für Kurse).

## Wie oft es läuft (29.12.2026)

Im Zeitplan standen alle drei Stunden, gestartet hat GitHub die ersten fünf geplanten Läufe mit 6, 11, 10, 9 und 10 Stunden Abstand (alle durchgelaufen, je rund 35 Minuten: 2.976, 3.162, 3.261, 3.298, 3.308, 3.341 Pools, davon 998 bis 1.110 mit Fonds, Aktie oder Metall).
Den Spiegel der Fables-Beweise startet es statt alle 15 Minuten auch nur alle 4 bis 9 Stunden. Deshalb steht die Action jetzt alle 20 Minuten im Plan und läuft zusätzlich nach jedem Lauf des Spiegels an; ihr erster Schritt (`faellig`) lässt sie nur weitermachen, wenn das letzte Verzeichnis
älter als zweieinhalb Stunden ist. Ob das reicht, zeigt erst der Betrieb.

**Zwei Chains standen seit dem ersten Lauf still, und jeder Lauf sah gut aus.** Die Suche in den Aufzeichnungen (`pool-logs.ts`) liest ab dem Block, an dem sie aufgehört hat. Der Knoten von BNB Chain hält nur rund 10.000 Blöcke (75 Minuten): Nach Stunden Pause war der erste fehlende Block weg, die Suche brach dort ab und fing
beim nächsten Lauf wieder bei ihm an. HyperEVM bremst („rate limited“) und wurde nach vier Versuchen aufgegeben. Arc blieb an einem HTTP 429 hängen, Base an einem Aussetzer. Jetzt sucht sie den ältesten Block, den der Knoten noch hat, und macht dort weiter; bremsende Knoten fragt sie langsam und mit fester Zeitgrenze;
und das Protokoll nennt je Chain, wie viele Blöcke verloren oder noch offen sind. An den echten Knoten geprüft: BNB Chain holt in 2 Sekunden auf (364.000 Blöcke verloren), Base in 3, Arc in 50. HyperEVM lässt nur etwa 5 solche Fragen je Minute zu und bleibt zurück. Verloren gehen damit höchstens Uniswap-V4-Pools, die
auch DexScreener nicht unter den 30 größten eines Token nennt: Pools der übrigen DEXe erfragt der Lauf direkt bei den Factorys. **Lehre: „so weit der Knoten zurückreicht“ klang nach Erfolg. Ein Protokoll muss sagen, was fehlt.**

**Der Probelauf danach verschwieg BNB Chain noch einmal** (29.12.2026): Ihr Knoten war kurz überlastet, ein Ersatzknoten sprang ein, und der lehnt jede Suche in den Aufzeichnungen ab. Das galt als „diese Chain hat keine“, ohne ein Wort im Protokoll. Jetzt wartet
die Suche länger, als die App einen überlasteten Knoten meidet (zwei Minuten), und sagt sonst, woran es lag.

## Zu Unrecht abgelehnt (29.12.2026)

**77 echte Pools auf Base fehlten seit dem 27.12.2026** (Uniswap V3 37, Aero 33, PancakeSwap 6, SushiSwap 1, darunter ANTc/USDC mit rund 55.000 $). Sie standen als „andere Bauart“ auf der Liste der Absagen, und die gilt 90 Tage. Der Knoten hatte „zu viele Anfragen“ gesagt;
ethers macht aus jeder Fehlerantwort auf einen Aufruf eine `CALL_EXCEPTION`, und das las der Lauf als „der Vertrag kennt diese Funktion nicht“. Jetzt unterscheidet `contractSaysNo` (`src/apr.ts`), ob die Chain nein sagt oder nur der Knoten. Dazu gilt eine Absage erst lange,
wenn ein zweiter Lauf sie bestätigt, und ein Pool, der einmal geprüft war, wird durch eine spätere Absage nicht aussortiert (`keptVerdict` in `src/pool-verify.ts`). Alle 1.290 gespeicherten Absagen noch einmal gefragt: 77 waren falsch.
**Lehre: Eine Störung ist keine Absage. Was lange gilt, muss zweimal gesagt worden sein.**

Derselbe Fehler steckte bei Hybra (überlasteter Knoten: „nicht gestaked“) und beim Einfügen einer Vault-Adresse („kein Vault nach ERC-4626“); beides behoben.

## Was in einem stillen Pool liegt (29.12.2026)

Ein neuer Lauf neben dem alten verglichen (3.523 gegen 3.417 Pools): 16 Pools fehlten im neuen, und in den meisten lag weiter Geld.
- **Pools ohne Fonds, die einmal im Verzeichnis standen,** fragte das Skript nicht mehr an der Chain, wenn DexScreener sie nach ein, zwei Tagen ohne Handel strich: Das galt nur für Pools mit einem Fonds. Zwölf fielen so heraus.
  Jetzt zählt „stand im letzten Verzeichnis“ genauso.
- **Uniswap V4 ohne Quelle:** wUSDM/USDC auf Ethereum (1,4 Mio. $) kennt weder DexScreener noch GeckoTerminal. Der Bestand steht in den Ticks: `v4Held` (`src/pool-factories.ts`) geht vom Kurs aus nach beiden Seiten durch die Tick-Karte des
  Pools, bis keine Liquidität mehr da ist, und zählt zusammen. An 35 Pools auf sechs Chains gegen das Verzeichnis gehalten: 27 stimmen auf 2 % genau. Die acht anderen einzeln nachgesehen: Bei fünf stimmen die Mengen, nur
  der Token ohne eigenen Kurs zählt bei uns höchstens so viel wie die Gegenseite (`worth`); bei einem hat keiner der beiden Token einen Kurs; bei einem (USDC/ROLL) liegt das Geld neben dem Kurs, wo es nichts verdient, und zählt absichtlich nicht;
  und USDC/ANTc auf Base ist leer, obwohl DexScreener 99.785 $ nennt. Braucht die Schrittweite des Pools, geraten wird sie nie. Zwei bis zehn Sekunden je Pool.
- **Wie groß war das Loch?** 3.170 V4-Pools aus den Aufzeichnungen der Chains, zu denen keine Quelle Zahlen hat, einzeln nachgesehen: 685 haben Liquidität, keiner davon 1.000 $ (der größte 994 $). Eine grobe Obergrenze hatte bei 104 mehr
  vermuten lassen, bei wSPYx/USDC auf Ink sogar 1,86 Mio. $; darin liegen 465 $. **Obergrenzen nie als Funde melden.**
- Die Suche der App zählt genauso, wenn jemand die Nummer eines solchen Pools einfügt, und sagt „gerade nicht lesbar“, wenn die Chain schweigt. Vorher hieß das „kaum Geld darin“.

## Wo es weiter blind ist

- **Pools mit weniger als 1.000 $** stehen absichtlich nicht drin.
- **Token, die kein Katalog kennt.** Bis zum 27.12.2026 war das die größte Lücke: Die Pools fehlten, weil die Token fehlten. Gefunden erst mit einer Suche, die nichts von den Katalogen weiß (`unbekannte-token.ts`: jeden Ticker bei
  DexScreener suchen und die Treffer gegen CoinGeckos ganze Liste halten). `token-liste.mjs` las nur CoinGeckos Kategorien, und die führen viele Token der Emittenten nicht oder spät; dazu galt eine Schwelle von 5.000 $. So
  fehlten zum Beispiel 58 Aktien von Coinbase (die meisten Pools rund 8.000 $), CRCLon auf Robinhood und MEITUANB und KUAISHOUB auf BNB Chain (je rund 100.000 $). Jetzt gilt die ganze Liste, die Schwelle ist 1.000 $, und jeder Lauf des Verzeichnisses sucht neue Token selbst (`scripts/neue-token.ts`).
  **Lehre: Eine Suche, die vom eigenen Katalog ausgeht, findet nie, was dem Katalog fehlt.**
  Gegenprobe danach (221 Suchen, alle beantwortet): Von 188 unbekannten Token ab 1.000 $ war keiner mehr von einem bekannten Emittenten, übrig waren Scherz-Coins und Nachahmer (auf Solana ein „SpaceX“ mit angeblich 2,9 Mrd. $).
  Gesucht sind darin rund 60 Ticker, nicht alle.
  Es bleibt offen, was kein bekannter Emittent ausgibt: auf Arc handeln „CRCL“, AAPLx, SPYx und SPCXx, die kein Emittent bestätigt; Aktionariat (Schweizer Firmen, eigener Market-Maker); Securitize (nur zwischen geprüften Wallets).
  Solche Pools findet die Suche der App weiter über ihre Adresse.
- **Schlüssel von Uniswap V4:** Gebühr, Schrittweite und Hook eines Pools stehen nur im Eintrag seiner Entstehung, und die Knoten geben alte Einträge ungern her. `scripts/pool-keys.ts` sucht ihn: rund um den ersten Handel, sonst über den
  Zustand der Chain (ab welchem Block gibt es den Pool?), zuletzt aus den Quittungen dieses einen Blocks. Damit sind fast alle geklärt: Auf Robinhood und X Layer redet meist der Hook mit oder kostet zu viel, die 10 auf Ink gehören gar
  nicht zu Uniswap, sondern zu Calamari (gleiche Bauart, eigener Vertrag). Ohne Schlüssel bleiben einzelne auf BNB Chain (dort gibt kein erreichbarer Knoten alte Einträge) und solche, bei denen ein Knoten gerade bremst; der nächste Lauf fragt wieder.
- **Schweigt ein Knoten,** fehlt der Pool in diesem Lauf und kommt mit dem nächsten (am 27.12. 42 Pools). Ethereum und BNB Chain geben nur Logs der letzten rund 10.000 Blöcke. HyperEVM drosselt, dort (und auf Mantle und Arc) braucht es seit dem 30.12.2026 keine Logs mehr, siehe unten.
- **Solana:** nur die Token der App, Orca, Raydium und Meteora (DLMM). Der öffentliche Knoten drosselt; dann gelten die Pools des letzten Laufs.

## Nicht verwaltbar, und warum

- **Altes Aerodrome und Velodrome:** seit 2.3.3 verwaltbar, siehe letzter Abschnitt („DEXe“).
- **Metric** (BNB, Robinhood, Ethereum): Den Preis macht ein Orakel, es gibt keine Range.
- **Calamari** (Ink): sieht aus wie Uniswap V4, hat aber seinen eigenen Vertrag (wAAPLx, wNVDAx und wSPYx gegen ETH).
- **V2-Pools, andere Bauarten, Hooks,** die beim Ein- oder Auszahlen mitreden oder den Tausch über 3 % verteuern.

## Kein Pool zweimal

Mit dem Verzeichnis standen zuerst 22 Pools doppelt in der Liste und rund 20 weitere fast: Fables' Pools sind Uniswap-V4-Pools mit eigenem Hook und kamen von DexScreener noch einmal als solche; DefiLlama rundet die Gebühr von V4 auf
0,01 % (0,9987 % heißt dort 1,00 %) und nennt bei Hooks eine andere als die gemessene; zwei Pools eines Paars mit derselben Gebühr nahmen einander den Platz weg; der Gebühren-Pool von KittenSwap und Thena sah aus wie der mit Farm.
Behoben in `mergePools`/`matchLlama` und `withFablesFees`; geprüft mit der ganzen Liste (`finderList` mit dem Verzeichnis): keine Adresse zweimal.

## Stimmt der Umsatz, aus dem die APR kommt?

`umsatz-kette.ts` zählt jeden einzelnen Tausch der letzten 24 Stunden auf der Chain und hält ihn gegen DexScreener und GeckoTerminal (27.12.2026): Robinhood und Base stimmen bis auf wenige Prozent überein, etwa NVDAc/WETH auf Base
97.589 $ zu 94.391 $. **Die Zahlen der App stimmen also; was sich ändert, ist der Markt:** Aktien-Pools handeln am Wochenende und an Feiertagen einen Bruchteil, und die APR der letzten 24 Stunden fällt mit. Deshalb steht daneben
der Schnitt über 7 Tage, sobald das Verzeichnis genug Tage gesehen hat.

Grenzen der Knoten bei Logs: Robinhood und Arbitrum 100.000 Blöcke je Abfrage, Avalanche und Base 50.000 (publicnode Base höchstens 10 Adressen, mainnet.base.org antwortet mit 429; Base macht 432.000 Blöcke am Tag), Polygon und
Optimism 10.000, Ink 1.000, X Layer 100.

**Noch einmal am 29.12.2026, mit den Zählern der Pools selbst:** 152 Pools auf Base, OP Mainnet, Unichain, Ink und Mantle, gebuchte Gebühren gegen Umsatz mal Gebühr: Median 1,00, keiner unter 0,29. Nur bei Token, für die es keinen verlässlichen Kurs gibt, nennt DexScreener
ein Vielfaches: GROW/RALLY 44.623 $ (wirklich etwa 300 $), GROW/GULD 29.985 $ (etwa 1.840 $), GULD/CDXR 8.884 $ (fast nichts). Die Karte zeigt dort trotzdem rund 0 % APR, falsch ist nur die Zahl neben „Vol. 24 h“.
**Versucht und verworfen:** den Umsatz verwerfen, wenn die Bücher des Pools ihm um das Zehnfache widersprechen. An echten Pools traf das die drei gar nicht (ohne Kurs auch keine Bücher in Dollar), dafür CRV/cbBTC auf Base, und dort zu Unrecht: 209 Tausche über rund 74.000 $ stehen auf der Chain,
danach zog jemand das Geld am Preis ab. Die Bücher sagen, was eine Einheit Liquidität verdient hat, nicht, wie viel davon tagsüber da war.

## Chains ohne Uniswap V4: jedes Paar statt der Logs (30.12.2026)

Im Protokoll des Probelaufs stand „Logs auf 999: nicht gelesen … rate limited“. Der Stand dahinter: In drei Tagen hatte die Suche auf HyperEVM **1.000 Blöcke** gelesen, 212.000 fehlten, 86.400 kommen am Tag dazu. Gemessen: 1.000 Blöcke je Suche, zwei bis
fünf Suchen je Minute, gleich wie oft man fragt. Eine Suche statt zwei je Abschnitt, mehr Pausen und acht statt vier Minuten halfen nicht (3.000 Blöcke in 167 Sekunden); wieder ausgebaut.
Aus den Logs behält die Suche nur Pools, deren beide Token die App kennt. Auf einer Chain ohne Uniswap V4 kennen die Factorys jeden davon: `everyToken` (alle Token der App dort), jedes Paar mit jedem Fonds, 22 Sekunden für 49 × 74 Paare auf HyperEVM, 10 auf Mantle, 1 auf Arc,
keines ohne Antwort, samt Vergangenheit. **Lehre: Bevor man eine Quelle schneller macht, fragen, ob eine andere dasselbe ganz weiß.**

**Pools von Uniswap V4 ohne Schlüssel:** Unter „0 Pools nach ihren Ticks gezählt“ verbargen sich 787 Pools mit Liquidität, deren Tick-Abstand niemand nannte (Robinhood 630, Base 74, Ink 55, X Layer 19), sie galten ohne ein Wort als leer. Bei 71 davon ist nach oben gerechnet Platz für
1.000 $. Der Abstand steht im Log ihrer Entstehung: `poolsFromLogs` merkt ihn sich jetzt, bei älteren sucht ihn `keyFromLog`, aber nur, wenn die Liquidität für 1.000 $ reichen kann (`v4Held` fragt erst dann). Die acht größten Verdachtsfälle einzeln angesehen: 0 bis 404 $, es fehlte also
kein Pool von Belang. Was offen bleibt, zählt das Protokoll („mit unbekanntem Tick-Abstand“).

## Alle Pools aus den Verträgen der DEXe selbst (30.12.2026)

Aufträge des Nutzers (30.12.2026): „Es fehlen so viele Pools / Bei stables fehlen die ganzen ausländischen Währungen / CHF, gbp, ausd etc etc. / … / Edelmetalle, Aktien und ETFs sind ebenso noch nicht vollständig“, „Wir verlassen uns zu sehr auf coingecko und das halte ich für keine gute Lösung“ und
„Stelll bitte endlich sicher dass wirklich alle Pools gefunden werden / Und wenn ich alle sagen meine ich alle / Fremdwöhrngen, Aktien, Rohstoffe, Edelmetall, krypto baskets. Etf etc / Wirklich alles !“
Die Suche ging bisher von Token aus, die ein Katalog kennt. Der neue Weg fragt niemanden mehr, welche Pools es gibt. (Die Token dazu: `notes/herausgeber/README.md`.)

**So geht es:** Jeder Position-Manager der V3-Bauart führt eine nummerierte Liste aller Pools, in denen je eine Position eröffnet wurde (`_poolIdToPoolKey`), zeigt sie aber nicht. `scripts/pool-scan/PoolScan.sol` wird für einen einzelnen `eth_call` an dessen Adresse gelegt (nichts wird gesendet, nichts veröffentlicht) und liest
seinen Speicher: 3.000 Pools je Abfrage, samt dem Geld darin. Bei Uniswap V4 dasselbe über die Positionen (`positionInfo` Platz 9, `poolKeys` Platz 10); das Geld zählt der Vertrag Tick für Tick. Wo die Liste im Speicher steht, findet `listOf` selbst (Platz 10 bis 20), auch bei Algebra Integral mit Deployer im Schlüssel
(Nest, Alandale, Blackhole, Supernova, Thena, KittenSwap). Zählen: `node --max-old-space-size=4000 --import tsx scripts/pool-scan/zaehlen.ts <chain> <datei> [v3|v4|<dex>]`, Namen der unbekannten Token: `token.ts`.

**Gezählt auf allen 14 Chains** (Pools mit mindestens 500 $ in bekannten Token | dazu Pools, deren Token keinen Kurs haben; daneben, wie viele Pools aus zwei bekannten Token ab 1.000 $ es gibt und wie viele davon das Verzeichnis vom 30.12.2026, 17:10 UTC kannte):

| Chain | Pools ab 500 $ | ohne Kurs | aus bekannten Token ab 1.000 $ | davon im Verzeichnis |
|---|---|---|---|---|
| Ethereum | 5.412 | 626 | 1.123 | 523 |
| Base | 4.579 | 117 | 592 | 388 |
| Robinhood Chain | 13.922 | 81 | 675 | 483 |
| BNB Chain | 5.615 | 918 | 827 | 511 |
| Arbitrum | 892 | 46 | 340 | 150 |
| Polygon | 741 | 176 | 226 | 99 |
| OP Mainnet | 253 | 6 | 123 | 55 |
| Avalanche | 179 | 3 | 71 | 39 |
| HyperEVM | 367 | | 171 | 123 |
| X Layer | 148 | 45 | 64 | 34 |
| Ink | 120 | | 42 | 34 |
| Unichain | 89 | | 45 | 29 |
| Mantle | 19 | 39 | 12 | 10 |
| Arc | 6 | | 4 | 4 |

**Der Nutzer hatte recht: Rund 1.830 von 4.315 Pools aus lauter bekannten Token fehlten.** Dauer: Robinhood Chain 682 s, Base 463 s, BNB Chain 88 s, Ethereum 55 s, die übrigen 10 bis 26 s.
Nach Art, ab 1.000 $ (Krypto und Stablecoins = K, Fonds, Aktien und Metalle = F, unbekannt = x): KK 3.044, KF 1.120, FF 151, Fx 3.398 (fast alle auf Robinhood Chain), Kx 19.229, zusammen 26.942.

**Rund 100 Pools standen nur im alten Verzeichnis,** einzeln nachgesehen: V4-Pools, deren Geld neben dem Kurs liegt (werden seitdem mitgezählt, wenn beide Token bekannt sind); Pools, deren Geld fast ganz im Token ohne Kurs steckt; inzwischen geleerte; und Pools, in denen nie jemand über den üblichen Position-Manager eingezahlt hat
(nest-cl rstHYPE/wstHYPE auf HyperEVM mit 127.874 $, WBNB/LIME auf PancakeSwap). Für die bleiben DexScreeners Listen je Token und das vorige Verzeichnis als zweite Quelle.

**Solana:** Orcas und Raydiums eigene Dienste nennen in Sekunden jeden Pool mit Geld und Umsatz (`solana-alle.mjs`): 6.884 ab 1.000 $. Von 2.779 mit einem bekannten Fonds, einer Aktie oder einem Metall stehen **2.359 nicht im Verzeichnis,** weil `scripts/solana-pools.ts` nur neun Gegenstücke gelten lässt (SPYx/STONK 1,03 Mio. $,
DATABRICKS/USDC 263 Tsd. $, CRUSOE/USDC 260 Tsd. $, OPENAI/USDC 215 Tsd. $). Mit Handel ab 100 $ am Tag: 40 aus zwei solchen Token, 347 gegen einen bei Jupiter geprüften Token (48,4 Mio. $), 45 gegen einen unbekannten (11,7 Mio. $), dazu 560 Pools aus zwei geprüften und 333 gegen einen unbekannten Coin. Meteora: siehe nächster Abschnitt.

**Auch dieser Weg ist blind** für DEXe, die die App nicht kennt (V2, PancakeSwap Infinity, Metric, Calamari …), und auf Uniswap V4 für Pools, in denen nur Hooks Geld halten.

**Regeln, Umbau des Programms und erster Probelauf:** nächster Abschnitt.

**Fremdwährungen** sind seit dem 30.12.2026 im Code (`src/currencies.ts`, `src/currency-data.ts`: 283 Verträge in 25 Währungen; Quellen DefiLlama, Superchain-Liste, PancakeSwap, Ondo und von Hand nachgewiesene in `scripts/waehrungen-hand.ts`; Kurse von Chainlink auf der Chain). Neu lesen: `npx tsx scripts/offene-listen.ts <ordner der Listen> <ordner der Zählungen> --schreiben`.
Keine Rubel-Coins (A7A5 und andere: für Nutzer in der EU durch Sanktionen gesperrt).

**Werkzeuge in diesem Ordner:** `alt-neu.ts` (altes Verzeichnis gegen die Zählung), `arten-zahl.ts` (Pools nach Art der Token), `lebend.ts` (was DexScreener zu fehlenden sagt), `fremd.ts` (wie viele Fragen kosten Pools mit unbekanntem Token), `tiefe-eins.ts` und `v4-fehlt.ts` (ein V4-Pool, zweimal gezählt), `solana-alle.mjs`, `solana-fehlt.ts`, `solana-arten.ts`, `solana-pools-art.ts`
(Solana), `waehrung-schwankung.ts` (wie stark eine Währung schwankt, aus Chainlinks Runden). `S` ist der Ordner mit den Zählungen.

## Das neue Verzeichnis-Programm: Regeln, erster Probelauf, was noch fehlt (31.12.2026)

`scripts/pool-verzeichnis.ts` ist umgebaut (Branch `claude/practical-babbage-b8064s`, **noch nicht auf `main`**, dort läuft weiter das alte): Hauptquelle sind die Listen der DEXe auf den Chains, dazu DexScreener, das vorige Verzeichnis und die Quellen der App. Solana steht in `scripts/solana-verzeichnis.ts`, neue Token in `scripts/neue-token.ts`
(am Vertrag des Herausgebers, `scripts/herausgeber.ts`), die Regeln ohne Netz in `scripts/pool-scan/auswahl.ts` mit `test/pool-auswahl.test.ts`. Probelauf: `DETAILS=1 node --max-old-space-size=6000 --import tsx scripts/pool-verzeichnis.ts <neuer ordner> <ordner mit dem alten pools.json und zustand.json>`; `DETAILS=1` schreibt `herkunft.json` (wer den Pool nannte, warum er fehlt).

**Regeln, welche Pools hineinkommen** (`auswahl.ts`):
- Zwei bekannte Token: ab 1.000 $, ohne Bedingung an den Handel.
- Ein Token, den die App nicht kennt, den aber jemand anderes als Coin führt (CoinGecko, auf Solana Jupiter): ab 1.000 $, davon 500 $ in bekannten Token, ohne Bedingung an den Handel. Ohne diese Regel fielen 345 Pools des alten Verzeichnisses heraus (SAN, MOR, SDL …).
- Fonds, Aktie, Metall oder Währung gegen einen Token, den niemand führt: 1.000 $, 500 $ bekanntes Geld, 100 $ Handel am Tag, 3 Tage alt.
- Ein Coin gegen einen solchen: 10.000 $, 2.500 $, 1.000 $, 3 Tage. Ab 25.000 $ bekanntem Geld auch ohne Handel.
- **Eingebildete Beträge:** Ein Pool hält höchstens 20-mal so viel, wie in bekannten Token darin liegt („50 Mio. $“ POO lagen gegen 27.053 $).
- **Nachahmer** (heißt wie ein großer Coin oder ein Fonds und ist es nicht) bleiben draußen, außer ihre Adresse führt jemand als eigenen Coin.
- Was fehlt, wird je Chain mit seinem Grund gezählt (`counts` in der Datei; ältere Apps übergehen das Feld).

**Erster Probelauf** (vor der Regel für gelistete Coins, 2.318 s): **5.554 statt 4.068 Pools**, 1.178 mit Fonds, Aktie oder Metall, 985 KB, 35 neue Token am Vertrag erkannt. Ethereum 1.420, BNB Chain 1.148, Base 938, Robinhood Chain 743, Arbitrum 386, Polygon 298, HyperEVM 198, OP Mainnet 148, X Layer 84, Avalanche 78, Unichain 50, Ink 46, Mantle 11, Arc 6.
Draußen blieben 14.657 „unbekannter Token“, 618 „Gebühr zu hoch“, 177 „Hook redet mit“, 77 „Hook zu teuer“, 16 „Hook nicht messbar“; bei fremden DEXen liegen 413 Pools mit einem Fonds. Erwartet mit den heutigen Regeln: 8.300 bis 9.000 EVM-Pools und rund 1.700 auf Solana, 1,7 bis 1,9 MB (gepackt 650 bis 800 KB).
Welche Quelle was brachte (genannt / im Verzeichnis / nur von ihr): Listen der DEXe 16.458 / 5.528 / 2.238, DexScreener 3.614 / 993 / 9, Quellen der App 4.127 / 2.863 / 5, voriges Verzeichnis 4.068 / 3.319 / 6, GeckoTerminal 23 / 15 / 1, Factorys 1.856 / 1 / 1, Logs 564 / 2 / 2.
Zeiten: Listen der Chains bis 874 s (Robinhood 852, Base 545, sonst unter 175), DexScreener 402 s, Factorys bis 1.079 s, Logs 1.365 s, Liste der App und GeckoTerminals Seiten bis 1.502 s, Zahlen 1.643 s, Chain 1.659 s, GeckoTerminals Zahlen 480 s.

**Gefunden und behoben:**
- **Die Münze der Chain heißt in V4-Pools Adresse null,** bei DexScreener wie bei GeckoTerminal. 169 ETH-Pools galten deshalb als „Kurs nur aus diesem Pool“. Jetzt `pricedAs` (`src/pool-numbers.ts`).
- **Orcas Warnung gilt dem Token, nicht dem Pool** und heißt nur: Orca hat ihn nicht eingestuft (auch den echten TAO, LINK, AAVE). Seit 2.1.1 sperrte die App diese Pools; jetzt legt sie dort an und sagt es im Formular (`unrated`). Gesperrt bleiben Splash-Pools (`shut`).
- **DexScreener nennt unter `tokens/v1` nur einen Pool je Token:** gut für Kurse, unbrauchbar zum Suchen. Alle Pools nennt nur `token-pairs/v1` (höchstens 30 je Token).

**Wo eine Quelle blind ist:** DexScreener kennt keine V4-Pools auf Arbitrum, Polygon und OP Mainnet und nichts auf X Layer; dort hat nur GeckoTerminal Zahlen (`/networks/<netz>/dexes/<dex>/pools?page=1..10&sort=h24_volume_usd_desc`: `uniswap-v4-arbitrum`, `uniswap-v4-optimism`, `uniswap-v3-x-layer`, `uniswap-v4-x-layer`, Polygon unter `polygon_pos`).
**Der Liste des Position-Managers fehlen Pools, in die ein anderer Vertrag eingezahlt hat:** syrupUSDG/USDG auf Ethereum `0x7a52ba9092e364c766820ed007fd0fc13be21290d329eaade1948c984c821f2d` (1,97 Mio. $, ohne Hook, die App könnte ihn verwalten), syrupUSDC/USDC auf Base `0x22c561b359…` (484 Tsd. $), AEON/USDC auf Arbitrum `0xc49d2f2793ac…` (2,69 Mio. $), dazu Flaunchs Pools mit Hook.
Stichprobe (220 von 513 Token auf Ethereum, 201 auf Base): 34 und 59 V4-Pools ab 1.000 $ fehlten in der Liste, die meisten ganz gewöhnliche.

**Uniswap auf Arc und HyperEVM (seit 31.12.2026 in der App, `src/dexes.ts`):** Uniswap V3 und V4 gibt es dort seit September; keine der bisherigen Suchen konnte es bemerken, weil sie von den DEXen der App ausgehen. Gefunden beim Vergleich mit GeckoTerminals Liste der DEXe (`dexe-je-chain.ts`) und mit Uniswaps eigener (`uni-vergleich.ts`).
Auf Arc: V3 40.232 Pools, 150 mit Geld; V4 353.353 Positionen, 216 mit Geld; 366 Pools ab 500 $, 22 davon aus zwei bekannten Token: **cirBTC/USDC V3 0,01 % `0x82916bee18fCEF517B26C72d7Cb5F13694E1dB41` mit 11 Mio. $ und 16 Mio. $ Umsatz am Tag,** syrupUSDC/USDC V4 0,05 % (962 Tsd. $), Gold XAUM/USDC V3 0,05 % `0x5E82892d361A6C680027A97da2280064B8FC8A52` (258 Tsd. $), XTEN/USDC V4 0,9 % (240 Tsd. $).
HyperEVM: nur drei Pools ab 500 $, einziger mit einem bekannten Token USDC/XMRn V3 0,3 % `0x30a48F7Aadf555B6CdCd59604af9fefDA0418CBD`. Anlegen, Tauschen, Gebühren abholen und Auflösen am echten Knoten durchgespielt (`scripts/rehearsal/position.ts`, nichts gesendet): Arc V3 (cirBTC, XAUM) und V4 (XTEN) und HyperEVM V3 bestehen. Hält niemand beide Token, kauft das Skript den zweiten vorher im selben Aufruf.
Arcs eigene Münze ist USDC; Pools damit (Adresse null) lässt die App aus (`isUnwrappable`): Der Position-Manager kann sie dort nicht umwandeln. Uniswaps Adressen auf den anderen Chains stimmen mit denen der App überein, außer dass StateView, Quoter und Router auf Avalanche nicht in seiner Liste stehen (nachsehen).

**CommunityV3 auf Ethereum (seit 31.12.2026 in der App, `community-v3`):** Uniswap V3 noch einmal, gefunden als GeckoTerminals `communityv3`: 20 Pools, 14,4 Mio. $, fast nur Ondo-Aktien gegen USDC und gegeneinander.
Fabrik `0x00a38533c68327aBE0Cc265436e036066E2D6B38` ohne Besitzer (niemand kann Gebühren abzweigen oder Stufen ändern), Position-Manager `0xDd2B…987a`, Router `0xd53b…4C1E`, Quoter `0xCC1c…e90A`: angelegt am 03.09.2026 von einer Wallet nacheinander, Byte für Byte Uniswaps Verträge (verschieden ist nur die Adresse der Fabrik darin). 25 Gebührenstufen von 0,01 bis 5 %. Wer die Seite betreibt, steht nirgends.
So gefunden: Zeit der ersten Pools (DexScreener) → Block → die Transaktion, die den Pool anlegte. Für den nächsten Fall macht das `dex-vertraege.ts`: aus einem Pool die Fabrik, ihr Besitzer, der Position-Manager (Mint-Ereignisse) und die Router (Absender der Tausche mit derselben Fabrik).

**DEXe der Arten, die die App kann, je Chain nachgesehen (31.12.2026, `dexe-je-chain.ts`; HyperEVM, Mantle und Arc stehen im letzten Abschnitt; Geld und Umsatz am Tag aus den 20 größten Pools bei GeckoTerminal):**
- **Eingebaut:** SushiSwap V3 auf der Robinhood Chain (0,3 Mio. $; HYPE, META und SUSHI; ohne Quoter, also mit dem eigenen der App). Probe am echten Knoten bestanden, ebenso Uniswap V3 auf HyperEVM (USDC/XMRn).
- **Nicht eingebaut, mit Grund:** Ramses V3 auf Polygon (0,45 Mio. $, 2 Mio. $ Umsatz): Der Pool behält 80 % der Gebühren für das Protokoll, Rewards gibt es nicht (Voter null), ein Position-Manager ist nicht eingetragen. Giga V3 auf der Robinhood Chain (Bauart PancakeSwap V3, 0,4 Mio. $): kaum Geld in echten Paaren, bei DexScreener fast kein Handel, der Besitzer der Fabrik ist ein unbekannter Vertrag.
  Pangolin V3 auf Avalanche (82 Tsd. $), PotatoSwap V3 auf X Layer (65 Tsd. $), QuickSwap V4 auf Polygon (45 Tsd. $), Velodrome Slipstream auf Unichain (32 Tsd. $) und SquadSwap auf BNB Chain (102 Tsd. $): zu klein. Biswap V3 auf BNB Chain meldet 22 Mio. $ und 66 Milliarden $ Umsatz: Das kommt von Pools mit erfundenen Kursen.
- **Andere Bauart, die die App nicht kann:** PancakeSwap Infinity auf BNB Chain (21 Mio. $, 166 Mio. $ Umsatz am Tag, vor allem Werbe-Token), Pharaoh DLMM auf Avalanche (3,3 Mio. $; dorthin ist der Handel von Pharaoh V3 gezogen), Ekubo auf Ethereum (3,7 Mio. $).
- `reservoir-v3-ink` ist nur GeckoTerminals Name für Uniswap V3 auf Ink.

**Solana** (`scripts/solana-verzeichnis.ts`, 25 s für alles): 2.580 Pools von Orca, 8.000 von Raydium, 186 von Meteora; davon 1.678 im Verzeichnis (bisher 533), 621 mit Fonds oder Währung. Draußen: 881 „unbekannter Token“, 60 „Nachahmer“, 31 „keine Range“ (Splash), 31 „Token mit Abzug“, 29 „Gebühr zu hoch“, 6 „Geld nur in unbekannten Token“, 3 „ohne Namen“.
Meteora hat einen neuen Dienst, der alle Pools nennt: `https://dlmm.datapi.meteora.ag/pools` (Beschreibung: docs.meteora.ag, „dlmm/overview“). Aus der Cloud gesperrt, auf GitHub nicht; bis er freigegeben ist, kommen Meteoras Pools über DexScreener, also nicht alle. 195 von 1.382 Pools weichen vom Kurs bei Jupiter um mehr als 5 % ab, fast alle ohne Handel; davor warnt die App schon.

**Tempo der App mit dem längeren Verzeichnis** (`finder-tempo.ts`, Rechner, ungebremst; Pools / KB / ein Zusammenführen): 5.554 / 984 / 27 ms, 7.120 / 1.166 / 30, 10.120 / 1.687 / 57, 13.120 / 2.208 / 58. Zwei Vereinfachungen gleichen es aus (gebaut): in `compose` (`src/app/pool-finder.ts`) `renewed` nicht für Einträge aufrufen, die aus dem Verzeichnis selbst kommen; in `mergePools` `pairKey` je Pool einmal rechnen.

**Geändert in `scripts/pool-verzeichnis.ts`** (A bis F, alle gebaut; was dabei herauskam: nächster Abschnitt):
- A. Kurs für Token ohne Marktkurs (EURe, eMXN, eUSD auf Polygon zählten als 0, ihre Pools fielen still weg): erst Markt, dann der Wechselkurs der Währung (`readRates`, `currencyAt`), dann 1 $ bei `isDollarAt`; an `coinsOn` und `PoolPurse` geben.
- B. DexScreener nach **jedem** Token fragen, den die App kennt (`everyToken`: 2.866, rund 250 s neben den Listen der Chains): findet, was dem Position-Manager fehlt. `ds-alle.ts` macht das schon einmal für alle.
- C. Gelistete, der App unbekannte Token aus den Pools (3.630) auf drei Läufe verteilt ebenso fragen; Gefundenes bleibt über das vorige Verzeichnis.
- D. Die Schritte über die Factorys streichen (rund 200 s für einen Pool), die Suche in den Logs bleibt.
- E. GeckoTerminal nur noch nach DEXen seitenweise fragen, wo DexScreener blind ist (siehe oben, rund 110 s), beides gleich zu Beginn neben den Listen der Chains.
- F. Nachsehen: USD3/USDC (180 Tsd. $), USDP/USDC, STRK/USDC und XTEN/USDC auf Ethereum kennt der Position-Manager, aber keine Quelle nannte sie im Probelauf (`warum-nicht.ts 1 …`).
Danach zweiter Probelauf, Vergleich (`verzeichnis-vergleich.py`, `verzeichnis-warum.py`, `vettern-evm.ts`, `verhaeltnis.ts`, einmal nach Geld sortiert ansehen; zweifelhaft: BTC.b/cbBTC auf Ethereum `0x9c25d738109f…` mit 5,09 Mio. $), dann `.github/workflows/pool-verzeichnis.yml` (mit `node --max-old-space-size=6000 --import tsx`, Auslöser auch für `scripts/pool-scan/**`,
`scripts/solana-*.ts`, `scripts/xstocks.ts`, `scripts/herausgeber.ts`). Das größere Verzeichnis erst zusammen mit der schnelleren App veröffentlichen: Die Apps bis 2.3.2 lesen dieselbe Datei.

**Lehre:** Eine Suche findet nur DEXe, die sie kennt, und Verträge altern. Vor jedem größeren Release `uni-vergleich.ts` und `dexe-je-chain.ts` laufen lassen.

**Neue Werkzeuge:** `ds-alle.ts` (jedes Paar jedes bekannten Token), `v4-ausserhalb.ts`, `v4-im-manager.ts`, `v4-fremd.ts` und `warum-nicht.ts` (V4-Pools, die der Zählung fehlen), `gecko-seiten.ts`, `dexe-je-chain.ts`, `uni-vergleich.ts`, `uni-neu-scan.ts`, `arc-null.ts`, `null-adresse.ts`, `bezeugt.ts`, `offener.ts`, `verhaeltnis.ts`, `namensvettern.ts`, `vettern-evm.ts`, `solana-probe.ts`, `orca-risk.mjs`, `namen.ts`,
`finder-tempo.ts`, `finder-profil.ts`; Listen von Änderungen, die ein Test bemerken muss, in `gegenproben/` (für `scripts/gegenprobe.py`).

## Vier Probeläufe später: was jetzt gilt (31.12.2026 abends)

Alles auf dem Branch `claude/dreamy-curie-4b9gp5`, **noch nicht auf `main`** (dort läuft weiter das alte Programm). Die Änderungen A bis F oben sind gebaut.

**Vierter Probelauf** (2.434 s): **8.621 EVM-Pools** (veröffentlicht am selben Tag: 4.133), 1.550 davon mit Fonds, Aktie, Metall oder Währung, dazu 2.689 auf Solana (648), 1.861 KB, 110 gelernte Token, 385 leere Einträge fremder Listen (`blanks`, siehe unten).
Je Chain: Ethereum 2.357, Base 1.762, BNB Chain 1.581, Robinhood Chain 1.099, Arbitrum 523, Polygon 457, HyperEVM 251, OP Mainnet 193, X Layer 93, Avalanche 91, Ink 65, Unichain 57, Arc 55, Mantle 37.
Draußen: 20.989 „unbekannter Token“, 1.275 „Gebühr zu hoch“ (10,6 Mio. $), 582 „Hook zu teuer“ (23,8 Mio.), 428 „Hook redet mit“ (72,2 Mio.), 146 „Geld nur in unbekannten Token“, 111 „Nachahmer“ (91,8 Mio.), 69 „Token mit Abzug“, 30 „keine Range“, 19 „Hook nicht messbar“, 5 „Kurs nur aus diesem Pool“, 4 „ohne Namen“, 2 stumm (BNB Chain).
Mit einem Fonds, aber nicht verwaltbar: 164 V2-Pools (16,8 Mio. $), 154 anderer Bauart (8,3 Mio.), 65 bei einem fremden DEX (1,6 Mio.).
Nur von einer Quelle genannt: Listen der DEXe 2.402, DexScreener 31, GeckoTerminal 11, voriges Verzeichnis 10, Quellen der App 4, Logs 1, Factorys 0.
Gegen das veröffentlichte: 3.783 in beiden; weg sind 226 mit unbekanntem Token, 75 „nicht gefunden“ (einzeln an der Chain nachgesehen: leer oder unter der Grenze), 46 mit Geld nur in unbekannten Token, 3 Nachahmer (kommen wieder, sobald die Listen-Skripte liefen).
**In diesem Lauf standen drei Pools mit erfundenem Geld,** siehe „Geld, das es nicht gibt“. Danach geändert, der fünfte Lauf prüft es.

### Kurse: was ein Preis wert ist

- **Ein Kurs zählt nur so weit, wie Geld auf beiden Seiten steht** (`provenUsd` in `src/screener.ts`: höchstens das Zehnfache der kleineren Seite). Ein Pool mit 88.000 $ in einem Token und 1.200 $ im anderen sagt über den Preis nur so viel wie die 1.200 $. WYFI stand deshalb mit 7,41 statt 46,88 $ da, USDX (BNB Chain) mit 0,985 statt 0,737 $.
  Gemessen an allen 3.013 Token der App auf den EVM-Chains (`kurs-einseitig.ts`): 269 unsicher, davon 179 gleicher Kurs, 63 vorher auch ohne, **6 ein anderer** (USDX, GOOGLB auf BNB Chain 320,12 → 280,41, BLUR, DMT, ID, POWER), 21 verlieren DexScreeners Kurs (meist Aktien auf der Robinhood Chain, dann gilt der eigene Pool): „keine Zahl ist besser als eine falsche“.
- **DexScreeners `priceUsd` in Pools von Metric ist oft erfunden** (das Verhältnis der beiden Mengen; dort macht ein Orakel den Preis): `priceUnknown`. METAB stand so mit einem Bruchteil da.
- **Kein Preis, keine Zahl** (`isUnpriced`): Hat DexScreener für einen Pool keinen Preis, nennt es auch kein Geld, und vom Handel nur einen Teil (USDT0/WETH auf Mantle: 42.829 statt 446.226 $ am Tag). Ein Pool am Ende seiner Preisskala stand mit 2·10²⁶ $ da: Mehr als eine Milliarde (`MOST_POOL_USD`) zählt auch nicht.
  In 9.895 echten Antworten (31.12.2026) kam Geld ohne Preis nie vor, ein Preis ohne Geld 118-mal (V4-Pools wie M/USDT auf BNB Chain): Dort zählt der Handel. Gefragt wird das überall, wo die App Pools von DexScreener liest, auch im Katalog und bei Solana. In Tests deshalb nie ein Paar ohne `priceUsd` erfinden.
- **Ein großer Pool mit falschem Kurs zog 821 Pools auf Ethereum aus der Liste** (60 Mio. $): In Curves TriCrypto-Pool `0xf5f5b97624542d72a9e06f04804bf81baa15e2b4` nennt DexScreener für WETH einen falschen Preis. `marketOf` nimmt deshalb den Preis nach dem mittleren gehandelten Dollar, nicht den des größten Pools; wird kaum gehandelt (unter 1.000 $), gilt der Kurs, den schon jemand kennt.
- **Der Pool und der Markt** (`kurs-gegen-markt.ts`, liest `slot0` jedes Pools): 4.902 Pools gelesen, 131 weichen um mehr als das Eineinhalbfache ab, fast alle ohne Handel (OHM/sUSDS `0x0858e2b0f9d75f7300b38d64482ac2c8df06a755` mit 7,7 Mio. $, USDC/ANVL, ETH/FOOM, WETH/wPE, DOG/wstETH …). Auf Solana 286 von 2.701.
  **Regel „verlassen“** (`isForsaken`): mehr als das Doppelte neben dem Markt **und** unter 100 $ Handel am Tag → draußen, Grund „Kurs neben dem Markt“. Wer dort einzahlt, gibt dem Nächsten Geld. Wird gehandelt, bleibt der Pool drin (ETH/cbETH V4 mit 26 Tsd. $ am Tag). Auf Solana erklärt der Faktor aufgeteilter Aktien (SNDK ×8, SPACEX ×5, TQQQx ×2) den Rest.

### Geld, das es nicht gibt

1. slisBNB/WBNB „2·10²⁶ $“ (`56:0x4fa74f7346a8dde3f02e03abcb527a71829a0ab4`): Preis am Ende der Skala.
2. ETH/noice „12 Mrd. $“, wirklich 157 $ (`8453:0x663c709a765297e8dc71ef8cd112aad38705c3fe3cf4316b04fb5a849c46fae4`): KyberSwap nannte den Pool „ETH/ETH“, gezählt wurde also ETH statt NOICE. **Welche Token ein V4-Pool hält und in welcher Reihenfolge, sagt nur die Chain;** Einträge mit zweimal demselben Token übergeht `sourceEntry` (`hasTwins`).
3. GOLDV/PAXG „3,85 Mrd. $“ (`8453:0xb4172e7359a8a028cfebb27d4702f48ac46cb40e26a835706df680dbaab27181`): falsches Gold, und GeckoTerminals Betrag galt als bekanntes Geld. Bekannt ist er nur noch, wenn **jeder** Token bekannt ist.
Dazu eine Grenze für alles, was durchrutscht: Kein Pool hält über eine Milliarde $ (`MOST_POOL_USD`; der größte echte hat 100 Mio.). Das Protokoll meldet so etwas als `FALSCH GEZÄHLT`. Beträge zählen zum Kurs des Marktes, wenn der des Pools fehlt oder mehr als das Doppelte daneben liegt (`withHeld`, `isFair`).

### Leere und halbe Einträge fremder Listen

- **20 von rund 870 veröffentlichten V4-Pools halten nichts** (USDC/QUADRA auf Base „2,09 Mio. $“): DefiLlama und KyberSwap zählen Geld, das neben dem Kurs lag oder längst weg ist. Die Ticks der Chain entscheiden. Punkt F damit gelöst: USD3/USDC, USDP/USDC, STRK/USDC und XTEN/USDC auf Ethereum sind wirklich leer.
- **`blanks` in `pools.json`:** was fremde Listen als Pool mit Geld führen und die Chain als leer kennt. Die App blendet es aus, solange das Verzeichnis frisch ist (`PoolListing.gone`). Gemessen an 9.427 Einträgen der Quellen auf EVM-Chains (`ohne-verzeichnis.ts`): 8.553 im Verzeichnis, 874 nicht, davon 459 von DefiLlama mit einem unbekannten Token ohne Handel („54 Mio. $“).
- **Solana, DefiLlama gegen die Listen der DEXe:** 2.080 Einträge, 845 ohne Gegenstück: 418 gibt es beim DEX nicht mehr (gezeigt wurden 29 bis 85 % APR), 253 unbekannter Token, 21 mit Abzug, 20 Nachahmer, 16 unter 1.000 $. Alle draußen, solange das Verzeichnis frisch ist; über die eingefügte Adresse findet man sie weiter.

### Solana: jede Liste vom DEX selbst

Meteora: `GET https://dlmm.datapi.meteora.ag/pools?page=&page_size=(bis 1000)&sort_by=tvl:desc&filter_by=…`, einzeln `/pools/<adresse>`, CORS offen, seit dem 31.12.2026 für die Umgebung freigegeben. Alle 3.517 Pools über 100 $ stimmen mit ihren Konten überein, 493 der 500 größten bis auf 2 % mit dem Geld auf der Chain. Anteil des Protokolls 5, 10 oder 20 %.
Antworten auf Unbekanntes: Raydium `data:{count:0}` bzw. `data:[null]`, Fehler als HTTP 500; Orca `data:[]` bzw. 404; Meteora `total:0` bzw. 404. 365 Pools zahlen die Gebühr nur in einem Token (`collect_fee_mode` 1). Programm 0.13.1 lehnt Einzahlungen ab, deren Anteil in einem leeren Fach unter einer Einheit liegt: in `e2e:solana` beobachten.
Zu Recht draußen: eUSD/USDC `c84u6RqY…`, GLDY/USDC `7z9ijqqa…`, Tesseras tKalshi, tSpaceX, tOpenAI (0,2 % je Überweisung). PreStocks behält je Überweisung ein: OPENAI und ANTHROPIC 5 %, NEURALINK 3 %, SPACEX und XAI 1 %.

### Chains und ihre Knoten

- **Mantle:** vier Pools fehlten wegen eines stummen Knotens; ein Pool ohne Antwort gilt jetzt nirgends mehr als leer.
- **Logs, höchste Weite einer Suche:** Robinhood Chain und Arbitrum 100.000 Blöcke, Base (publicnode) und Avalanche 50.000, Ethereum, BNB Chain, OP Mainnet, Polygon, Unichain, Arc und Ink (rpc-qnd) 10.000, HyperEVM 1.000, X Layer 100. `logNodeOf` nimmt je Chain den Knoten mit der weitesten. BNB Chain gibt Logs nur der letzten rund 250 Blöcke her: `isLogless`, dort sucht niemand mehr.
- **Schlüssel unbekannter V4-Pools** rechnet `guessV4Key` aus den üblichen Stufen nach, statt im Log zu suchen.
- **Eine Absage „anderer DEX“ gilt 30 Tage,** außer die App lernt einen DEX dazu (`dexesOn`).

### DEXe: suchen nach der Fabrik, nicht nach dem Namen

`fremde-dexe.ts` nimmt jeden Pool, den das Verzeichnis als „anderer DEX“ weglässt, und fragt ihn nach seiner Fabrik. **Eine Suche nach Namen fand nie, was der Name verschweigt:** DexScreener nennt das alte Aerodrome genauso „aerodrome“ wie das neue. Alle 14 Chains sind damit durchgesehen.

| Neu in der App | Fabrik | im vierten Lauf |
|---|---|---|
| Aerodrome (alt) auf Base, erste (2024) | `0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A` | 162 Pools, 22,5 Mio. $, 13,0 Mio. $ Umsatz am Tag |
| … zweite (17.10.2025) | `0xaDe65c38CD4849aDBA595a4323a8C7DdfE89716a` | 54 Pools, 6,9 Mio. $ |
| … dritte (07.04.2026) | `0xf8f2eB4940CFe7d13603DDDD87f123820Fc061Ef` | 109 Pools, 6,7 Mio. $, 3,9 Mio. $ am Tag |
| Velodrome (alt), OP Mainnet | `0xCc0bDDB707055e04e497aB22a59c2aF4391cd12F` | 24 Pools, 866 Tsd. $ |
| Velodrome (alt), Ink und Unichain | `0x04625B046C69577EfC40e6c0Bb83CDBAfab5a55F` | 12 Pools, 428 Tsd. $; 2 Pools, 29 Tsd. $ |
| Agni auf Mantle | `0x25780dc8Fc3cfBD75F33bFDAB65e969b603b2035` | 16 Pools, 12,9 Mio. $, 1,5 Mio. $ am Tag |
| CommunityV3 auf Ethereum | siehe oben | 87 Pools, 29,4 Mio. $ |
| SushiSwap V3, Robinhood Chain | | 18 Pools, 2,5 Mio. $ |
| Uniswap V3 auf Arc | | 19 Pools, 12,2 Mio. $, 16,2 Mio. $ am Tag |

- **Aerodrome und Velodrome (alt):** Die Gauges sind seit dem 22.10.2026 zu Ende, die Pools zahlen ihre Gebühren den Anbietern (`unstakedFee()` ist 0). Verwaltung, Router und Quoter sind bis auf die eingebauten Adressen Byte für Byte gleich; `fee()` ist dynamisch. KyberSwaps `aerodromecl`, `aerodromecl2`, `aerodromecl3` sind die drei Fabriken (45 von 45 richtig).
  Im Gauge des WETH/USDC-Pools (`0xF33a96b5932D9E9B9A0eDA447AbD8C9d48d2e0c8`) liegen noch 2.690 Positionen, die nichts verdienen: Die App erkennt so eine Position (`inDeadGauge`). DefiLlamas APR dafür ist viel zu niedrig (1,4 statt 13,5 %).
- **Agni:** Das Protokoll nimmt 32 bis 34 % der Gebühr (an allen 16 Pools gelesen). Bei DefiLlamas Zinsen steht es nicht, GeckoTerminals Seite (`agni-finance`) fragt das Programm nicht: Die Liste der Chain reicht.
- **Nicht eingebaut, mit Grund:** Lista DAOs V3 auf BNB Chain (`0xcb010ed…`; 15 Positionen, die Verwaltung ist vermutlich austauschbar). Topaz auf BNB Chain (`0x73dc984d…`, Slipstream-Bauart, 5 Pools, 242 Tsd. $, 1,6 Mio. $ am Tag, 10 % Abzug ohne Gauge): vielleicht später. Zu klein: Arc `0xc481038c…`, `0xb89df768…`, `0xaa5865dc…` (auch Robinhood Chain), Robinhood Chain `0x5481864d…`,
  OP Mainnet `0xe13dd1fb…`, `0x548118c7…`, Ethereum `0x956920f9…`, BNB Chain tiktokfun `0xad18ed8d…`, unchain-x `0x82fa7b2c…`, `0x571521f8…`, Base Alien Base `0x0fd83557…`, Solidly V3 `0x70fe4a44…`, HyperEVM `0x2e08f5ff…`, `0x2dc0ec0f…` und ultrasolid (120 Tsd. $), Mantle FusionX (`0x530d2766…`, 65 Tsd. $).
- **Andere Bauart:** Curve und Verwandte auf Ethereum (209 Pools ohne Fabrik, 374 Mio. $, einer allein 178,5 Mio.), LFJ auf Avalanche (44 Pools, 7,75 Mio. $), Merchant Moe auf Mantle (3,5 Mio. $), PancakeSwap Infinity auf BNB Chain (21 Mio. $, 166 Mio. $ Umsatz am Tag). Bauen ginge nur als eigene neue Art von Position: dem Nutzer als Möglichkeit nennen.

### Token, die heißen wie ein Dollar

Im Finder stehen unbekannte „Dollar“ unter „Krypto“, bis eine Liste sie kennt. Aus dem dritten Lauf, noch zu prüfen, wenn `token-liste.mjs` gelaufen ist:
- **Echt nach CoinGeckos Liste:** USDfr `1:0xcc07e7c4e5e35affd47b351e420a22c667d7f83d`, syrupUSDG `42161:0xe1b0dc5a21b10f1634fbfbe9976fba2ee2e1c762`, syrupUSDC `42161:0x41ca7586cc1311807b4605fbb748a3b8862b42b5` (und `196:0xd503b0581aa504e75b345bf4cb8c359d8d1a042f`), reUSDe `1:0xddc0f880…`, sUSD1+ `56:0x4f2760b3…`, DFiUSD `1:0xdf100b8a…`, aptUSD `1:0x093df218…`, VUSD `1:0xca83dde9…`, USDM1 `1:0x90a1717e…`,
  sUSDD `56:0x8ba9da75…`/`1:0xc5d6a7b6…`, USDHL `999:0xb50a96253abdf803d85efcdce07ad8becbc52bd5`, USDRIF `42161:0x8eef5ed3…`, sUSDS `8453:0x5875eee11cf8398102fdad704c9e96607675467a`/`10:0xb5b2dc7fd34c249f4be7fb1fcea07950784229e0`, SPUSD `137:0xe979926c…`, eUSD (alt) `1:0x97de57ec…`, iUSD `1:0x0a3bb08b…`, USDX `137:0x1ff2a62d…`, USDat `56:0x0bb150df…`,
  USDA „Atlantis USD“ `0x36c51c465f5f8f25dc201f0152357cca394d2510` (Robinhood Chain, Arc, Base, BNB Chain), srUSDe `1:0x3d7d6fdf…`, reUSD `43114:0x180af87b…`, USDFI `56:0xc9f5955f…`, sUSDe `0x211cc4dd073734da055fbf44a2b4667d5e5fe5d2` (Base, Arbitrum …), frxUSD `0x80eede496655fb9047dd39d9f418d5483ed600df` (Unichain, Ink, Polygon …), limUSD `999:0x1822bd33…`, sUSD `56:0xbe192275…`, USDX (Stables Labs) `56:0xf3527ef8…`,
  USDe auf Mantle `0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34`, YUSD auf Avalanche `0x111111111111ed1d73f860f57b2798b683f2d325`, DUSD (Alto) `1:0x63d74d22…`. Nicht in dessen Liste: RLUSD auf Base `0x3ea828723d70b406041f055d007e39fe302e0715`.
- **Kein Dollar mehr:** USDz auf Base `0x04D5ddf5f3a8939889F11E97f8c4BB48317F1938` (0,337 $): steht seit dem 31.12.2026 in `BROKEN_DOLLARS`.
- **Zweifelhaft oder falsch:** USDM „USD Mapped Token“ `1:0xbbaec992fc2d637151daf40451f160bf85f3c8c1`, enUSD `1:0x00f04529…`, bUSDT `56:0x00f5bf58…`, USDX „USDBox“ `56:0x181c07b8…`, USDT.z `56:0x4be35ec3…`, TFUSD `56:0x1794f2bb…`, USDi `1:0xaf115714…`, USDx `1:0xddf73eac…`, omUSD `1:0xd3043d66…`, USDm `8453:0x30ca9d6be6a5e0a52aa74112e3508feaaba99596`, USAD „Lydia USAD“ auf Base `0x3d66e6fe9a3cf698db5af3d70830b299c9235151` (51 Mio. gegen 312 USDT).

**Namensvettern, die echt sind** (`HAND_COINS` in `scripts/weitere-token.mjs`, Brücke oder Eigentümer nachgesehen): HYPE auf der Robinhood Chain `0xd6adce5eac5f40d29e2101436c38cf1cee8f4856`, auf Arbitrum `0x0e867974275cd31c25015c2753c9d75f9f355379` (LayerZero) und auf BNB Chain `0xaed86a53a8f3dbba4fb6ae7a5f65f337c606bf28` (Celer), TRX `0xfa1df3f6108db461fd89437f320fe50c125af5f0` und WBNB `0x7fdaa50d7399ac436943028eda6ed9a1bd89509f`
auf Base (Wormhole), PAXG auf Arbitrum `0xfeb4dfc8c4cf7ed305bb08065d08ec6ee6728429` (Arbitrums eigene Brücke), XRP auf Unichain `0x2615a94df961278dcbc41fb0a54fec5f10a693ae` (Universal). Zu Recht draußen: TRX auf Ethereum `0xd4f1baec…`, HOOD auf der Robinhood Chain `0x32ac8c1d…`, GME `0xc2362aff…`.

### Tempo

Die zwei zugesagten Vereinfachungen sind gebaut: die Liste zusammenzustellen dauert mit 10.117 Pools 51 statt 90 ms. Im App-Test auf ein Sechstel gebremst: Übersicht 73 ms, Positionen 59, Pools 103, DEXe 83, Swap 66, Bots 62.
Suche nach einer eingefügten Adresse an 14 echten Beispielen: 55 bis 1.400 ms, höchstens 7 Anfragen.

**Werkzeuge, neu:** `kurs-einseitig.ts` (jeder Token der App: alter gegen neuer Kurs), `kurs-gegen-markt.ts <lauf> [1.5] [chains]` (Preis im Pool gegen den Markt), `ohne-verzeichnis.ts <lauf> 30` (was die Quellen der App nennen und das Verzeichnis nicht), `ohne-preis.ts`, `fremde-dexe.ts <lauf>` (Fabriken der weggelassenen Pools), `dex-vertraege.ts <chain> <pool>` (alle Verträge eines DEX aus einem Pool). `S` ist der Ordner, in dem `verzeichnis/<lauf>/` liegt.

### Noch anzusehen (31.12.2026, vor der Pause)

- **Zweifelhafte stille Pools:** USAD/USDT auf Base `0x9a993fc0eec60faaa0c391ff11b840ce16685150` (51 Mio. USAD gegen 312 USDT), PRIME/USAT auf Avalanche `0x9257a6cf…`, COMP auf Ethereum `0x5598931bfbb43eec686fa4b5b92b5152ebadc2f6` (62.390 COMP gegen 0,06 WETH), BTC.b/cbBTC auf Ethereum `0x9c25d738109f…`,
  USDM/USDT auf Ethereum („20,1 Mio. $“, 8 Mio. $ am Tag: nachsehen, wie viel echtes USDT darin liegt), USDT/USDX auf BNB Chain (49,3 Mio. $, USDX hat seinen Kurs verloren).
- **Uniswap V3 auf HyperEVM** hat wirklich nur 8 Pools, zwei davon ab 500 $: einer gegen den Namensvetter „HYPE“ `0x0220be70f9ad72d943e34d56d4fa892608d5033d`, einer mit 2.141 USDC gegen den unbekannten `0xcb0e319f9e21221083023e3bc46bddee77c69b8f`. Das ist kein Fehler der Suche.
- **Der vierte Probelauf nach Handel und Ertrag sortiert:** am meisten Handel WETH/cbBTC bei Aero auf Base (201 Mio. $ am Tag), höchste APR 5.000 bis 9.500 % (Meme-Coins bei Meteora), 88 Pools über 1.000 %, 910 über 100 %; größter echter Pool PYUSD/USDS in V4 auf Ethereum (100 Mio. $). Oben stand nichts Erfundenes mehr.
- **Neue Token der Herausgeber,** die ein Lauf wieder melden sollte: Ethereum 16 (darunter MSTRx, TSLAx, COINx, AMZNx, CRCLx, HOODon, GMEon, BACon), BNB Chain 13 (BRK.Bx, MCDx, aWDH, oANTHROPIC, oOPENAI, NOKB, NVDLB, CRWDB, ORCLB, ASTSB, AVGOB, WENB, INTWB), X Layer 10 verpackte xStocks und BMNRx, Mantle wUSPXx,
  HyperEVM wANTx, EQMSFT, Solana GOOGLon, Base wtNVDA, Robinhood Chain GOOGLon und GMEon.
- **Wie FRAX zu Unrecht als Dollar geführt und berichtigt:** deUSD und sUSD auf Ethereum, TUSD auf BNB Chain (dort 1,25 $), MIM auf Base. Echt ist dagegen „Wormhole Wrapped USDT“ auf BNB Chain (1,00 $).
- **Idee:** Das Protokoll des Verzeichnisses könnte Namensvettern nennen, deren Kurs zum echten Coin passt: Unter ihnen sind die echten, die nur nirgends gelistet sind.

## Siebter Probelauf (01.01.2027, 1 Uhr UTC): nichts verloren

Auf f6e8fcf, 2.383 s, keine Zeile `FALSCH GEZÄHLT`, alle 14 Chains im Protokoll. **Gesichert in `lauf7/`** (gepackt, nur öffentliche Daten der Chains): `pools.json.xz` ist das Verzeichnis, `stand-des-laufs.json.xz` gehört als `zustand.json` daneben, `protokoll.txt` ist die Ausgabe.
Auspacken: `mkdir -p $S/verzeichnis/neu7 && xz -dc notes/pool-suche/lauf7/pools.json.xz > $S/verzeichnis/neu7/pools.json && xz -dc notes/pool-suche/lauf7/stand-des-laufs.json.xz > $S/verzeichnis/neu7/zustand.json`. Der Ordner geht mit dem nächsten ganzen Lauf wieder weg.

**8.376 Pools auf den EVM-Chains** (1.519 mit Fonds, Aktie, Metall oder Währung) **und 2.538 auf Solana** (645). Je Chain: Ethereum 2.247, Base 1.712, BNB Chain 1.548, Robinhood Chain 1.084, Arbitrum 511, Polygon 447, HyperEVM 245, OP Mainnet 189, Avalanche 90, X Layer 88, Ink 65, Unichain 57, Arc 56, Mantle 37.
**Gegen den sechsten Lauf** (8.449): 8.319 stehen in beiden, 57 sind neu, 130 weg. Jeder davon ist erklärt: 47 stehen neben dem Markt und niemand handelt dort, 35 haben einen Token, den niemand mehr nennt, bei 5 liegt das Geld nur in unbekannten Token, und die 43 „nicht gefundenen“ sind einzeln an der Chain gelesen: geleert (UTY auf Avalanche, vier Pools mit 5,8 Mio. $) oder knapp unter 1.000 $ gefallen.
**Oben nachgesehen** (nach Geld, Handel, APR und Umschlag sortiert): keine Zahl, die es nicht geben kann. Die höchsten APR haben Meme-Coins von heute mit 2 bis 3 % Gebühr.

## Sechster Probelauf (31.12.2026, 16 Uhr UTC): was hält und was offen ist

Auf 7f30638, 2.500 s, keine Zeile `FALSCH GEZÄHLT`. Seine Dateien stehen in der Geschichte des Repos (`notes/pool-suche/lauf6/`).

**8.449 Pools auf den EVM-Chains,** 1.525 davon mit Fonds, Aktie, Metall oder Währung, **und 2.541 auf Solana** (645); veröffentlicht sind am selben Tag 4.182 und 533. 2.262 Pools nennen nur die Verträge der DEXe selbst. Ohne Antwort der Chain blieben 14, 111 verlassene weit neben dem Markt fehlen.
Je Chain: Ethereum 2.285, Base 1.732, BNB Chain 1.556, Robinhood Chain 1.083, Arbitrum 508, Polygon 451, HyperEVM 246, OP Mainnet 193, Avalanche 94, X Layer 84, Ink 67, Unichain 57, Arc 56, Mantle 37.
Weggelassen: 20.908 mit einem Token, den niemand kennt, 1.265 mit zu hoher Gebühr, 582 mit zu teurem Hook, 412 „Hook redet mit“, 233 „Kurs neben dem Markt“, 154 „Geld nur in unbekannten Token“, 108 Nachahmer, 72 mit Transfergebühr, 31 ohne Range, 20 mit nicht messbarem Hook, 3 ohne Namen.

**Gegen den fünften Lauf** (8.477, 31.12.2026 mittags, vor den neuen Regeln für Dollar-Coins): 8.400 stehen in beiden, 49 sind neu, 77 weg. Davon 30 „nicht gefunden“ (einzeln an der Chain gelesen: Geld abgezogen, unter der Grenze, oder Coins ohne Beleg wie FUSD), 29 „unbekannter Token“, 13 mit Geld nur in Coins ohne Beleg (USAD/USDT, USDX …), 3 neben dem Markt, 2 mit zu teurem Hook.

**Durch den fünften Lauf gefunden und behoben:**
- **Pools ohne Namen:** Einen Pool, den nur die Chain kennt, ließ das Programm als „ohne Namen“ weg, obwohl beide Token in den Listen der App stehen (zwei USDG/WDAY auf der Robinhood Chain, IEMGon/EEMon auf Ethereum). Jetzt nennt `symbolAt` (`fund-tokens.ts`) den Namen.
- **Liste des alten Velodrome auf Ink und Unichain:** Die jüngere Fassung des Vertrags zählt ihre Pools einen Speicherplatz später. `listOf` (`scripts/pool-scan/lesen.ts`) sieht jetzt an beiden Stellen nach: Ink 81 Pools, 17 davon mit Geld (größter 248 Tsd. $), Unichain 15 und 3.
- **Eine stumme Börse auf Solana** nimmt die Pools der beiden anderen nicht mehr mit (vor dem Lauf behoben).
- cbETH stand im Protokoll mit 2.990 statt 1.890 $: nur die Schätzung vor dem Lauf, aus einem leer gekauften V4-Pool. Der Kurs danach und der Kursleser der App stimmen.

### Dollar-Coins ohne Beleg (erledigt am 31.12.2026)

Bis dahin zählte die App 218 Coins als Dollar, weil CoinGecko sie unter „Stablecoins“ führt (`STABLE_CATEGORIES` in `scripts/token-liste.mjs`). Jetzt entscheidet ein Beleg, und jeder Dollar der App hat einen (`scripts/dollar-belege.ts`, erzeugt; ein Unit-Test vergleicht beide Listen).

**Die Regel** (`judgeDollar` in `scripts/dollar-nachweis.ts`, 33 Gegenproben; gefragt von `scripts/offene-listen.ts`): Einen Dollar belegt nur, dass eine offene Liste den Vertrag nennt, oder ein Nachweis von Hand (`HAND_DOLLARS` in `scripts/waehrungen-hand.ts`). In dieser Reihenfolge:
1. DefiLlama nennt den Vertrag, in seiner Liste (`peggedData.ts`) oder in einem seiner Programme (`src/adapters/peggedAssets/<module oder gecko_id>/*.ts`: dort stehen USDC, USDT, DAI, GHO und die Brücken-Fassungen). Aufgegebene Coins (`delisted`, `deadFrom`, `deadUrl`) zählen nicht, verzinste (`yieldBearing`) auch nicht.
2. Die Superchain-Liste nennt ihn die Fassung eines so belegten Coins (gleiche `opTokenId`; sie prüft die Brücke). Fehlt sie, bricht das Programm ab: Sonst verlöre USDT auf Base seinen Beleg.
3. Von Hand, 4. fest in der App (`knownStables`),
5. dieselbe Adresse auf einer anderen Chain, wenn er auch so heißt (nur der Ersteller kann dort einen Vertrag hinlegen; so sind USD₮0 auf Base über Zora und axlUSDC über Kava belegt).

**Ergebnis:** 227 Dollar (205 DefiLlama, 7 von Hand, 10 dieselbe Adresse, 5 Superchain). Zehn der alten 218 sind heraus: USAD, BtcUSD, AIUSD und hyUSD auf Base, USDR, USD3, alUSD und das alte USDD auf Ethereum, FUSD auf Arbitrum, AXD auf Avalanche; dazu kamen 19, die eine Liste nennt, darunter ein USDT auf BNB Chain, der bis dahin als Krypto galt.
**Zwei Tabellen in der App** (`src/currency-data.ts`): `BROKEN_DOLLARS` (45, kosten nachweislich weniger) und `UNPROVEN_DOLLARS` (69, heißen Dollar, niemand steht dafür ein). `isDoubtfulDollar` fragt beide, `isBrokenDollar` nur die erste. Wer darin steht, zählt nirgends 1 $; der Stablecoin-Wächter passt trotzdem auf ihn auf (`watchedDollar`), Sparplan und Kurs-Order bieten ihn nicht an. Verzinste (USD3, hyUSD) stehen in keiner: Mehr als ein Dollar ist kein Schaden.
**Jeder Lauf urteilt neu:** Was in den Tabellen steht, prüft `offene-listen.ts` beim nächsten Mal wieder; die Einstufung in der Token-Liste behält `token-liste.mjs` (`keptKind`), sonst drehte jeder volle Lauf die Berichtigung zurück. Verlieren mehr als 10 % der Dollar ihren Beleg (`losesTooMany`) oder bleibt ein neuer ohne Urteil, schreibt das Programm nichts.
Aufruf, erst ohne `--schreiben`: `NODE_USE_ENV_PROXY=1 npx tsx scripts/offene-listen.ts <listen> <leerer ordner>`; `<listen>` enthält die Klone `defillama/peggedassets-server`, `ethereum-optimism/ethereum-optimism.github.io`, `pancakeswap/token-list`, `ondoprotocol/ondo-global-markets-token-list` (öffentlich, vorher `add_repo` mit Lesezugriff). Ein zweiter Lauf gleich danach findet 0 Neue.

| Coin | Befund |
|---|---|
| FEI, Ethereum | aufgegeben, aber `0x7842186C…49ce` gibt für 1 FEI genau 1 DAI, 2,77 Mio. DAI liegen darin: **Dollar** |
| axlUSDC, BNB Chain | Axelars Gateway nennt den Vertrag selbst (`tokenAddresses`): **Dollar** |
| USAT, Avalanche | derselbe Eigner wie der Vertrag auf Ethereum, den DefiLlama führt: **Dollar** |
| oUSDT, Base und OP Mainnet | Hyperlanes Register; 300.242 USDT liegen dafür auf Ethereum: **Dollar** |
| thUSD „Theo USD“, Ethereum | DefiLlama-Adapters nennt die Reserven: **Dollar** |
| miMATIC „MAI“, Polygon | der Dollar von QiDao, 694.000 $ hinter 0,997 $: **Dollar** |
| USAD „Lydia USAD“, Base `0x3d66e6fe…` | wirbt mit „34,69 Milliarden Dollar in den stärksten US-Banken“; echtes Geld in allen Pools rund 5.800 $: **keiner** |
| AIUSD, Base `0x409e79c9…` | Gebühren-Token der Plattform BridgeAxis, ein Pool mit 16.300 USDC: **keiner** |
| BtcUSD, Base `0xe4b20925…` | die Brücke hat am 14.12.2026 rund 2,89 Mio. BtcUSD ausgezahlt, ohne dass auf Base etwas vernichtet wurde: das meiste ist ungedeckt (steht in DefiLlamas Programm als Kommentar): **keiner** |
| AXD „Aesyx Dollar“, Avalanche `0x67ea3abd…` | 12.863 Stück, ein Pool mit 31.300 USDC zu 1,032 $, niemand steht dafür ein: **keiner** |
| USDR „Ring USD“, Ethereum `0x4ea40dce…` | 100,4 Mio. Stück, 380.000 $ echtes Geld in vier Pools; DefiLlama lässt ihn bei Ring ausdrücklich weg: **keiner** |
| USD3 „Web 3 Dollar“, Ethereum `0x0d86883f…` | verzinst, 1,148 Dollar je Stück; DefiLlama hat ihn deshalb auskommentiert: **kein** Coin zu 1 $ |
| altes USDD, Ethereum `0x0c10bf8f…` | nur in der Superchain-Liste, 7.200 $ zu 0,992 $, DefiLlama führt nur noch das neue: **keiner** |

**Der Kurs spricht dagegen** (`offDollar`: 3 % darunter ab 25.000 $ dahinter, 5 % ab 2.500 $, 5 % darüber): hyUSD auf Base (1,13 $, verzinst), alUSD auf Ethereum (0,962 $, 3,5 Mio. $ dahinter; auf OP Mainnet mit 0,984 $ bleibt er einer), FUSD auf Arbitrum (0,938 $). Zu wenig Geld für ein Urteil: apxUSD (Base), USDe (Ink).
**Der Markt beweist nichts:** Hinter thUSD lagen 20.600 $ fremdes Geld, hinter AIUSD 16.300 $. Und **eine Adresse im Text eines Programms ist kein Beleg:** Eine einfache Suche nannte BtcUSD belegt, dabei steht er dort nur im Kommentar. Deshalb liest `programContracts` nur, was das Programm selbst zählt.
**Ausgeraubte Brücken:** DefiLlama führt die Fassungen von Multichain (`hackedBridges.ts`, `bridgeData.ts`, 41 Verträge); sie gelten nie als Dollar. Von den 218 ist keine dabei.
**Vorher und nachher verglichen:** keine Zeile der Token-Liste verloren, 53 dazu, 11 anders eingestuft, 0 doppelt. Aus den Währungen fielen CNH₮ (heißt nur so) und IBEUR (verzinst), dazu kam KRW1 auf Polygon.

### Geld, das nur auf einer Seite liegt (erledigt am 31.12.2026)

Nach Geld sortiert standen drei Pools oben, in denen es das nicht gibt: USAD/USDT auf Base `0x9a993fc0eec60faaa0c391ff11b840ce16685150` (51,0 Mio. $, drin 51 Mio. USAD gegen 320 USDT), USDT/USDX auf BNB Chain `0xe3c0ab725a2c193f70b9b5a12742c7f7b80ac69c` (49,3 Mio. $; 50 Mio. USDX gegen 0,084 USDT) und USDX/USDC `0x7fe072e58bbb2f237461883cf8e98a8351785613` (22,1 Mio. $; 30 Mio. USDX gegen 0,92 USDC).
`MOST_OF_KNOWN` griff nicht, weil die App beide Token kannte. **Regel jetzt:** Was ein Pool an einem Coin hält, der sich nur Dollar nennt (`isDoubtfulDollar`: hat ihn verloren oder keinen Beleg), ist kein bekanntes Geld (`isMoney`, `src/fund-tokens.ts`). Sie gilt überall, wo „bekannt“ gezählt wird: DexScreeners Zahlen (`screenedPool`, `withHeld`), Fabriken (`PoolPurse`, `readGeckoPools`), KyberSwaps Einträge (`outOfThinAir`), das Verzeichnis (`demandsOf`, `countedNumbers`, `knownWorth`).
Als Token bleibt er bekannt (`trustedToken`): Sein Name ist kein Nachahmer, und seinen Kurs sagt der Markt (`marketOf`), sonst hätte er gar keinen mehr. Verlangt wird von so einem Pool, was ein gelisteter Coin auch bringen muss: 1.000 $ auf der bekannten Seite. Die Zahlen des letzten Verzeichnisses gelten für ihn nicht weiter, wenn einmal niemand antwortet (`lastNumbers`).

**Zuerst war eine Grenze für alle gedacht** (von einem Token zählt höchstens das 10- bis 20-Fache dessen, was in allen seinen Pools dagegensteht). An den 8.477 Pools ausprobiert, hätte sie echte Coins klein gerechnet: NEXO, FET, WLFI, rsETH, ZIG, SOL auf Unichain liegen wirklich einseitig in ihren Pools. Deshalb nur die Coins, die nachweislich keine Dollar sind.
**Gemessen am fünften Lauf:** 45 Pools mit so einem Coin. Hohl sind 6 (66,6 Mio. $: USAD/USDT, USDX/WBNB, USDC/BtcUSD, dreimal msUSD/USDC), 23 nennt DexScreener nicht oder nicht mit beiden Seiten (79,9 Mio. $, darin USDT/USDX und USDX/USDC), 16 bleiben zu Recht (1,76 Mio. $): msUSD/USDC auf Base mit 259.000 USDC, vier Pools mit USDR gegen je rund 95.000 $ echtes Geld. WHITE/WETH, USDM/USDT und USDT/UUSD stehen unverändert.
**In der App** stehen solche Pools nur noch, wenn auf der anderen Seite Geld liegt. Karte, Formular zum Anlegen und Tausch sagen dann, dass der Coin kein Dollar ist (`falseDollars`, `falseDollarText` in `hook-fee-ui.ts`).

### USDX kostete in der App 1 $ (erledigt am 31.12.2026)

`usdOf` nannte 1 $ für USDX auf BNB Chain, der dort, wo auf beiden Seiten Geld lag, 0,74 $ kostete. Der Grund war nicht die Tabelle, sondern ein **V4-Pool**: Bei V3-Pools liest der Kursleser das Guthaben des Vertrags, V4-Pools teilen sich einen, also glaubte er ihnen ungefragt. In diesem lagen Millionen USDX gegen ein paar Cent.
Jetzt muss ein V4-Pool, der einen Kurs nennt, `MONEY_USD` von der anderen Seite auszahlen können; gefragt wird der Quoter der Chain (`quoteExactOutputSingle`, `src/prices.ts`), höchstens alle zehn Minuten je Pool, zusammen mit den übrigen Fragen. Antwortet er nicht, gilt das als Schweigen, nicht als „kein Geld“. An den echten Chains nachgesehen: USDX hat jetzt keinen Kurs mehr, USDC, WETH, WBNB und WPOL sind unverändert.
Auf Arc ist die Münze der Chain ein Dollar und kein WETH: V4-Pools mit ihr zählten dort als WETH-Pools (`gasIsToken`).

### Ausgewertet: was die anderen Quellen nennen und die Chain nicht hat (31.12.2026 abends)

**Behauptetes Geld.** Von 542 Pools, die andere Quellen nennen und das Verzeichnis nicht hatte, liegt an der Chain gezählt bei 457 ungefähr so viel wie genannt (bis zum 1,5-Fachen), bei 46 weniger als ein Zwanzigstel: USDC/AVLT 474.499 $ genannt und 559 $ da, DYPE/USDT 263.667 und 83 $, WTAO/USDC 134.503 und 0 $.
Seitdem gilt `MOST_CLAIMED` (3, `src/pool-numbers.ts`): Wer mehr als das Dreifache dessen nennt, was die Chain zeigt, dem glaubt niemand mehr. Im Verzeichnis kommt so ein Pool in die ausgeblendeten (`isBlank`, `unsaid`), und was die App von einem Pool selbst gelesen hat, geht vor (`ownOf` in `src/app/pool-finder.ts`; nicht bei Pools mit eigenen Rewards). Über einer Milliarde (`MOST_POOL_USD`) zählt ein Pool nirgends mehr, egal wer ihn nennt.

**Hörensagen.** 103 Pools nannte nur GeckoTerminal. Mit zwei bekannten Token stimmten dessen Zahlen (74 von 74 auf 1 %), mit einem unbekannten nicht: Pilly/USDG stand mit 1.009 Mio. $ da und hielt nichts, JPG/USDC mit 2,2 Mio. $ und hielt 212 $. In der App steht so ein Pool nur noch, wenn auch das eigene Verzeichnis ihn hat (`isHearsay`, `src/pool-sources.ts`).

**Die 382 ausgeblendeten Pools des sechsten Laufs** einzeln an der Chain nachgezählt: 216 ohne Liquidität am Kurs, 63 mit unbekanntem Token, 46 leer, 45 mit Geld nur in unbekannten Token, 5 Nachahmer, 3 neben dem Markt, 3 mit zu teurem Hook, 1 mit einem Hook, der mitredet. 49 halten mindestens 2.000 $ bekanntes Geld; die 18 größten einzeln angesehen, alle zu Recht draußen bis auf einen. **Der eine war ein Fehler:**
- `196:0xdaa8c281…` auf X Layer hielt 268.506 USDT0. GeckoTerminal nennt nur die Summe, nicht, in welchem der beiden Token das Geld liegt. War einer unbekannt, galt das bekannte Geld als 0 $, und der Pool fiel weg. Das traf jede Stelle, an der nur GeckoTerminal Zahlen hat: X Layer und V4 auf Arbitrum, Polygon und OP Mainnet. Nach dem sechsten Lauf fehlten so 8 Pools mit 1,41 Mio. $ und 254.000 $ Handel am Tag,
  der größte USDG/syrupUSDG auf Arbitrum (`0xf748b0d5…`, 654.847 USDG). Jetzt zählt die Chain beide Seiten (`withAmounts`, `scripts/pool-scan/auswahl.ts`).
- Für V4-Pools braucht sie dazu deren Schlüssel, und den kannte für rund 85 niemand. Das Programm liest ihn jetzt aus dem Log der Gründung (`keyFromLog`) und merkt ihn sich (`keys` in `zustand.json`): 75 von 75 auf X Layer in 12 Sekunden, 4 von 4 auf Arbitrum, 2 von 2 auf OP Mainnet; 0 von 8 auf Polygon, dessen freier Knoten alte Logs nicht hergibt (der größte davon 18.191 $).

**Wo DexScreener keine V4-Pools kennt** (`V4_UNLISTED`): Arbitrum (21 Pools mit 6,66 Mio. $, 12 Token gibt es nur dort), Polygon (11 Pools, 4 Token) und OP Mainnet (1). Dort und auf X Layer fragt die App GeckoTerminal, auch beim Tausch und bei der Suche.
**Pools ohne bekannten Schlüssel** gab es auf jeder Chain: X Layer 75 der 186 mit Handel, Ink 14, Base 13, Robinhood Chain 10, Ethereum 8. Alle ließen sich finden (`src/app/v4-keys.ts`).

**Fremde Fabriken** (`fremde-dexe.ts`): 812 weggelassene Pools gefragt, keiner ohne Antwort, kein neuer DEX. Das ältere Pharaoh auf Avalanche (`0xaaa32926fce6be95ea2c51cb4fcb60836d320c42`, 5 Pools, 3,4 Mio. $) bleibt draußen: Fast alles liegt in UTY/USDC, einem Paar aus zwei Dollar mit 750 $ Handel am Tag und 0,01 % Gebühr, das sind 7 Cent am Tag für alle zusammen.
**Aktien, die nur geprüfte Wallets handeln dürfen:** v4HOOD, v4CRCL, v4COIN, v4MSTR, v4BTGO und v4SECZ auf X Layer (15.000 bis 140.000 USDC je Pool, bis 537.000 $ Handel am Tag) sind Uniswaps Hüllen um die Token von Securitize (`PERMISSIONED_TOKEN()`, `allowListChecker()`), der Hook `0xF151416e…3fff` hat alle Rechte. Wer nicht bei Securitize angemeldet ist, kann dort weder tauschen noch einzahlen.
**WETH/TYCO** (`0xba6b1b106aa4fcbb…`) fehlte nur, weil es den Token erst seit dem 28.12.2026 gibt. **WHITE/WETH** auf Ethereum (`0xc5c134a1f112…`, 21,9 Mio. $) ist echt: 13,6 Mio. $ davon sind WETH, nur handelt dort niemand.

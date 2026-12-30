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

- **Altes Aerodrome Slipstream auf Base** (zwei frühere Factorys): 18 Aktien-Pools, zusammen etwa 9.400 $ Umsatz am Tag. Die Gauges zahlen seit dem 22.10.2026 nichts mehr, neue Liquidität geht in die neuen Pools. Steht als
  „Aerodrome (alt)“ mit Grund da.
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

## Alle Pools aus den Verträgen der DEXe selbst (30.12.2026, in Arbeit)

Auftrag des Nutzers: „Es fehlen so viele Pools / Bei stables fehlen die ganzen ausländischen Währungen / CHF, gbp, ausd etc etc. / … / Edelmetalle, Aktien und ETFs sind ebenso noch nicht vollständig“ und „Wir verlassen uns zu sehr auf coingecko und das halte ich für keine gute Lösung“.
Die Suche geht bisher von Token aus, die ein Katalog kennt; nach Fremdwährungen fragt sie gar nicht. Der neue Weg fragt niemanden mehr, welche Pools es gibt:

**So geht es:** Jeder Position-Manager der V3-Bauart führt eine nummerierte Liste aller Pools, in denen je eine Position eröffnet wurde (`_poolIdToPoolKey`), zeigt sie aber nicht. `scripts/pool-scan/PoolScan.sol` wird für einen einzelnen `eth_call` an dessen Adresse gelegt (nichts wird gesendet, nichts veröffentlicht) und liest
seinen Speicher: 3.000 Pools je Abfrage, samt dem Geld darin. Bei Uniswap V4 dasselbe über die Positionen (`positionInfo` Platz 9, `poolKeys` Platz 10). Speicherplätze der Listen: Uniswap V3, PancakeSwap, SushiSwap, QuickSwap, Camelot, Pharaoh, Ramses, HyperSwap, Project X und Fluxion 11 (Zähler 13),
Aero, Up und Hybra 12 (14); mit Deployer im Schlüssel (drei Wörter, eigene Leseart noch zu schreiben) Nest, Alandale und Blackhole 14 (16), Supernova 17 (19), Thena und KittenSwap 16. Nachsehen: `speicherplaetze.ts`, zählen: `zaehlen.ts` (eine Chain dauert Sekunden bis drei Minuten).

| Chain | Pools in den Listen (V3-Bauart) | davon mit 500 $ eines bekannten Token | V4-Positionen | V4-Pools mit Liquidität am Kurs |
|---|---|---|---|---|
| Ethereum | 77.147 | 3.253 | 600.576 | 24.131 |
| Base | 1.081.879 | 4.143 | 3.487.873 | 420.518 |
| Robinhood | 450.012 | 1.768 | 4.616.864 | 129.068 |
| BNB Chain | 146.379 | 5.428 | 1.957.768 | 14.044 |
| Polygon | 50.144 | 1.014 | 196.691 | 682 |
| Arbitrum | 21.381 | 739 | 276.824 | 1.113 |
| OP Mainnet | 13.149 | 604 | 633.472 | 404 |
| HyperEVM | 10.947 | 459 | kein V4 | |
| X Layer | 7.412 | 135 | 43.212 | 2.306 |
| Unichain | 5.277 | 20 | 2.505.298 | 1.456 |
| Avalanche | 2.620 | 109 | 13.321 | 215 |
| Ink | 2.209 | 65 | 299.877 | 3.828 |
| Mantle | 96 | 63 | kein V4 | |
| Arc | 14 | 7 | kein V4 | |

Vergleich: Das Verzeichnis hat heute rund 3.500 Pools ab 1.000 $. **Noch nicht verglichen,** wie viele der gefundenen darin fehlen; das ist der nächste Schritt. Bei V4 zählt die Liquidität am Kurs, nicht das Geld: Die meisten sind winzig, was darin liegt, sagt `v4Held`.

**Auch dieser Weg ist blind** für Pools, in denen nie jemand über den üblichen Position-Manager eingezahlt hat (nur über Vaults oder eigene Verträge), und für DEXe, die die App nicht kennt.

**Als Nächstes:**
1. Leseart für die Listen mit Deployer (Integral: Nest, Alandale, Blackhole, Supernova, Thena, KittenSwap).
2. Name, Symbol und Stellen aller Token in den gefundenen Pools lesen; die Pools ab 1.000 $ auflisten, die das Verzeichnis nicht kennt, und alle Token, die die App nicht kennt. Das misst, wie viel fehlt.
3. Unbekannte Token am Vertrag des Herausgebers erkennen (gleiche Implementierung, gleicher Beacon, gleicher Eigentümer, Factory oder Liste des Herausgebers) statt an CoinGeckos Kategorien: xStocks, Ondo, Dinari, Backed, Robinhood, Coinbase und weitere; dasselbe für Metalle.
4. Fremdwährungen mit Nachweis (Chain und Herausgeber). Kandidaten: EURC, EURe, EURS, EURCV, EURA, EURI, EURQ, EURR, EURØP, VEUR, dEURO; ZCHF, VCHF, XCHF; tGBP, VGBP, GBPe; JPYC, GYEN; AUDD, AUDF, AUDM; QCAD, CADC; XSGD, XIDR; BRZ, BRLA, BBRL, BRL1; MXNB, MXNe, MXNT; TRYB; IDRX, IDRT; PHPC; ZARP; cNGN; KRWQ, KRW1; NZDS; COPM;
   A7A5; AxCNH, CNHT; wARS; dazu AUSD (Agora, ein Dollar-Coin) und weitere fehlende Dollar-Coins.
5. App: `assetOf`/`classify` (`src/pools.ts`) kennen heute nur Dollar und Euro. Weitere Währungen nach der Adresse, dann nach dem Symbol; Auswahl der Währung in der Gruppe „Stables“; Suche, Logos, Kurse zum Wechselkurs (**nie 1 $**), `trustedToken`, Steuer-Hinweis.
6. Das Verzeichnis (`scripts/pool-verzeichnis.ts`) beginnt mit diesem Weg; DexScreener, GeckoTerminal und CoinGecko nur noch zur Gegenprobe.

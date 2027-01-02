# Was der Bot genau macht

[Zurück zur Übersicht](../README.md)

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
   Kommt ein Angebot von KyberSwap oder Velora nicht durch, nimmt er die Pools des DEX (ab 2.3.3); zahlen die deutlich
   weniger, fragt er bis zu dreimal neu. Danach bleiben die Rewards bis zum nächsten Mal im Wallet, und es geht ohne sie
   weiter. Vorher hielt ein solches Angebot den ganzen Rebalance auf.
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
  Minuten von selbst heraus (siehe [Positionen und Modus](positionen.md)).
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
- **Gestörte Knoten (ab 2.4.1):** Verliert der Anbieter eines Knotens seine Rechner, kann er die Chain vom ersten Tag zeigen: ohne Verträge, ohne
  Guthaben (Ink am 01.01.2027). Bis 2.4.0 hielt der Bot eine Position dann an: „Auf Ink gibt es unter … keinen Uniswap V3-Position-Manager“. Jetzt
  fragt die App bei jeder leeren Antwort nach, ob der Knoten überhaupt einen Block nennt, nimmt sonst einen anderen und wartet, bis wieder einer
  richtig antwortet. Steht bei dir noch „Angehalten“ mit diesem Text: Es geht mit „Fortsetzen“ weiter, das Geld liegt unverändert in der Position.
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

**Kein teurer Tausch (ab 2.4.2):** Beim Rebalance tauscht der Bot etwa die Hälfte des Geldes. In einem Pool mit wenig
Geld verschiebt dieser Tausch selbst den Preis (Price Impact), und jedes Mal geht ein Stück verloren. Bis 2.4.1 hatte der
Bot dafür keine Grenze. Jetzt gilt für jeden Rebalance:

- **Erst rechnen, dann abziehen:** Bevor er die Position anrührt, holt der Bot das beste Angebot und vergleicht es mit dem
  Preis im Pool. Bei zwei Stablecoins (auch Euro, Franken und andere Währungen) darf der Tausch höchstens die Gebühr des
  Pools (davon zählen bis 0,15 %) plus 0,1 % kosten, bei allen anderen Paaren die Gebühr plus 0,5 %.
- **Zu teuer:** Die Position bleibt, wie sie ist, es geht nichts hinaus. An der Position steht, was der Tausch kosten würde.
  Alle 30 Sekunden legt der Bot die Range neu um den Preis von dann, fragt noch einmal und stellt sie auf, sobald es
  günstig geht. Dauert es länger als 5 Minuten, bekommst du eine Meldung. Solange der Preis außerhalb liegt, verdient die
  Position nichts.
- **Von Hand gilt dieselbe Grenze:** „Neu aufstellen“ und „Jetzt weiter“ sehen sofort nach, tauschen aber nie teurer.
- **Wird es erst mitten im Rebalance teuer,** liegen die Token im Wallet, und der Bot plant alle 30 Sekunden Range und
  Tausch neu. Beim Compound und Erhöhen zahlt er ein, was ohne den Tausch passt, der Rest bleibt für später.
- **Verschobener Preis bei Stablecoins:** Geben andere über 0,3 % (und die Gebühr) mehr als der Pool, hat jemand seinen
  Preis verschoben. Auch dann wartet der Bot.
- **Rewards** tauscht der Bot nicht, wenn dabei mehr als 3 % verloren gingen. Sie warten im Wallet auf das nächste Mal.
- **Auflösen und Verringern von Hand:** In einen der beiden Token tauscht der Bot nur noch, wenn höchstens 3 % verloren
  gehen, bei Stablecoins 1 %; sonst bleibt der Token im Wallet. Löst ein Schutz auf, gelten weiter 5 %: Dann ist Warten oft teurer.

Steht eine Position dauernd so da, ist der Pool zu klein für dein Geld: Nimm einen Pool mit mehr Liquidität. Gemessen am
02.01.2027 an 300 Pools, in denen gehandelt wird, mit rund 375 $ je Tausch: Bei Stablecoins gingen 98 % der Tausche sofort,
bei den anderen Paaren 97 %.

**Weggesprungener Preis (ab 2.3.3):** Verlässt der Preis die Range, liegt in einem kleinen Pool am neuen Preis oft kaum
noch Geld von anderen. Dann kann jemand den Preis fast umsonst weit verschieben, und eine neue Position um diesen
falschen Preis verlöre die Differenz an ihn (beim zehnfachen Preis fast die Hälfte). Vor jedem automatischen Rebalance
vergleicht der Bot den Preis des Pools deshalb mit dem, was die beiden Token anderswo kosten: in anderen Pools an der
Chain und bei DexScreener, auf Solana dazu bei Jupiter. Der Pool selbst zählt dabei nicht mit.

- **Andere nennen etwa denselben Preis** (bis 2 % und die Gebühr des Pools daneben): Es geht sofort weiter. So ist es fast
  immer.
- **Andere widersprechen:** Der Bot lässt die Position, wie sie ist, und wartet, bis der Preis wieder passt. An der
  Position steht, warum. Dauert es länger als 5 Minuten, bekommst du eine Meldung. „Neu aufstellen“ an der Position
  nimmt den Preis trotzdem, die App sagt vorher, wie weit er daneben liegt.
- **Sonst nennt niemand einen Preis:** Bei etwa jedem dritten Pool ist er der einzige brauchbare Markt eines Tokens. Dann
  gilt sein Preis. Nur nach einem Sprung um mehr als 25 % über die Range hinaus muss er erst eine Stunde stehen bleiben.
- **Wer den Preis kennt, antwortet gerade nicht:** Steht der Preis nahe an der Range, geht es sofort weiter, sonst wartet
  der Bot bis zu 10 Minuten auf eine Antwort.
- **Mitten im Rebalance:** Springt der Preis weg, wenn die alte Position schon aufgelöst ist, liegen die Token so lange im
  Wallet, und der Bot sieht alle 2 Minuten nach. „Jetzt weiter“ an der Position nimmt den Preis, wie er ist. Was der Bot
  mit seinem eigenen Tausch im Preis eines dünnen Pools bewegt, zählt dabei nicht als Sprung.

Die Wartezeit vor einem Rebalance (30 Sekunden) bleibt, wie sie ist. Gemessen am 31.12.2026 an 3.904 Pools, in denen
gehandelt wird: Nur bei 13 (0,3 %) nannten andere in dem Moment einen Preis, der weiter daneben lag.

Der Bot funktioniert auf allen Chains, auf denen Aero läuft (Base, OP Mainnet, Arbitrum, Ethereum, Ink,
Robinhood Chain, Arc): Die Aero-Verträge haben überall dieselben Adressen. Für Base, OP Mainnet, Arbitrum,
Ethereum und Ink kennt er zusätzlich den Reward-Token und die Dollar-Stablecoins. Auf Robinhood Chain und Arc
lernt er den Reward-Token erst beim ersten Entstaken (bis dahin fehlt die AERO-APR), und das Gas zählt dort
weder im Gewinn/Verlust noch bei der „Lohnt-sich“-Prüfung des Compounds mit (auf Arc wird Gas in USDC
bezahlt). Compoundet wird dort nach Plan. Die App verwaltet Positionen auf mehreren Chains gleichzeitig,
z. B. eine auf Base und zwei auf Robinhood Chain.

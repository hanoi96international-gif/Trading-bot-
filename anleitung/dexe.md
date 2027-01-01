# DEXe und Chains

[Zurück zur Übersicht](../README.md)

## Uniswap V3 („Finden“ → „DEXe“, ab 1.4.0)

Der Bot verwaltet jetzt auch **Uniswap-V3-Positionen** auf Base, Ethereum, Arbitrum und OP Mainnet, ab 1.8.0 auch
auf BNB Chain, Polygon und Avalanche, ab 1.10.0 auch auf **Robinhood Chain** (dort der größte DEX, vor allem
Aktien-Token gegen USDG) und **Unichain**, ab 1.23.0 auf **Ink** und **X Layer**, ab 2.3.3 auf **HyperEVM** und **Arc**: Rebalance,
Compound, Rest nachlegen, wie bei Aero.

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

## Uniswap V4 („Finden“ → „DEXe“, ab 1.9.0)

Der Bot verwaltet auch **Uniswap-V4-Positionen** auf Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon,
Avalanche und Unichain, ab 1.10.0 auch auf Robinhood Chain, ab 1.23.0 auf Ink und X Layer, ab 2.3.3 auf HyperEVM und Arc: Rebalance, Compound, Rest nachlegen, wie bei Uniswap V3. Oben unter „Finden“ → „DEXe“ Uniswap V4
wählen. Auf Arc ist USDC zugleich die Münze der Chain, mit der du Gas bezahlst. Pools, die sie als Münze statt als Token führen, lässt die App aus: Diese Fassung lässt sich nicht
einwickeln, und darauf ist der Bot angewiesen. Die großen Pools dort nehmen USDC als Token und gehen.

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

## PancakeSwap V3 („Finden“ → „DEXe“, ab 1.7.0)

Wie Uniswap V3, auf **Base, Ethereum, Arbitrum** und (ab 1.8.0) **BNB Chain**. Oben unter „Finden“ → „DEXe“
PancakeSwap V3 wählen: anlegen auf pancake.xyz (früher pancakeswap.finance, das jetzt dorthin umleitet) im Browser
der App, hinzufügen per Nummer oder suchen.

- **Gebührenstufen** 0,01 %, 0,05 %, 0,25 % und 1 %. Der Bot verdient mit PancakeSwap-Positionen die
  Handelsgebühren, auf BNB Chain ab 1.31.0 zusätzlich **CAKE** in der Farm (siehe unten). Bis 1.30.1 machte er kein
  CAKE-Farming.
- **Verträge:** NonfungiblePositionManager, SwapRouter (V3) und QuoterV2 von PancakeSwap (Adressen in
  `src/dexes.ts`, auf den Chains geprüft: dieselbe Factory, derselbe Deployer, WETH bzw. WBNB der Chain).

### CAKE-Farm (MasterChef V3, ab 1.31.0)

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

## SushiSwap V3 („Finden“ → „DEXe“, ab 1.8.0)

Wie Uniswap V3 (SushiSwap V3 ist eine Kopie davon), auf **Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain und
Polygon**, ab 2.3.3 auch auf **Robinhood Chain** (dort die Stufen 0,05 %, 0,3 % und 1 %, vor allem Aktien-Token und Coins gegen USDG). Oben unter „Finden“ → „DEXe“ SushiSwap V3 wählen: anlegen auf www.sushi.com im Browser der App, hinzufügen per
Nummer, suchen oder direkt aus dem Pool-Finder. Gebührenstufen wie Uniswap (0,01 %, 0,05 %, 0,3 %, 1 %); getauscht
wird über den ersten V3-SwapRouter (wie bei PancakeSwap). Kein Gauge, die Position verdient Handelsgebühren. Auf der Robinhood Chain
hat SushiSwap keinen Quoter; die App rechnet jeden Tausch dort mit ihrem eigenen vor (siehe Ramses V3 auf der Robinhood Chain).

## CommunityV3 auf Ethereum („Finden“ → „DEXe“, ab 2.3.3)

**CommunityV3** ist Uniswap V3 noch einmal, auf **Ethereum**, seit September 2026. Die meisten Pools halten **Aktien-Token von Ondo**
(gegen USDC oder gegeneinander, zum Beispiel NVIDIA gegen Tesla).

- **Was anders ist als bei Uniswap:** Die Fabrik der Pools hat keinen Besitzer mehr. Deshalb kann niemand einen Teil der Gebühren für das
  Protokoll abzweigen, sie gehen ganz an die Positionen. Und es gibt 25 Gebührenstufen von 0,01 % bis 5 %.
- **Geprüft:** Fabrik, Position-Manager, Router und Quoter sind Byte für Byte die Verträge von Uniswap V3 (an der Chain verglichen am 31.12.2026).
  Anlegen, Tauschen, Gebühren abholen und Auflösen sind an zwei echten Pools in einem simulierten Aufruf durchgespielt, nicht mit echtem Geld.
- **Vorsicht:** Der DEX ist jung, und wer die Seite communityv3.org betreibt, steht nirgends. Der Browser der App fragt dich dort deshalb
  erst, ob die Seite die Wallet benutzen darf. Du brauchst sie nicht: Anlegen, Tauschen und Auflösen gehen ganz in der App.
- Hohe Gebührenstufen heißen auch, dass ein Tausch im selben Pool teuer ist (ein Rebalance tauscht). Die App nimmt dafür den günstigsten
  Weg, auch über andere Pools, KyberSwap oder Velora, und zeigt vorher, was er kostet.

Oben unter „Finden“ → „DEXe“ CommunityV3 wählen: hinzufügen per Nummer, suchen oder aus dem Pool-Finder („Im Bot anlegen“).
Rechner-Bot: `DEX=community-v3`.

## Agni auf Mantle („Finden“ → „DEXe“, ab 2.3.3)

**Agni** ist der größte DEX dieser Art auf **Mantle** und eine Kopie von PancakeSwap V3 mit den Stufen 0,01 %, 0,05 %, 0,25 % und 1 %.
Rebalance, Compound, Nachlegen, Tauschen und „Position anlegen“ gehen wie dort.

- **Gebühren:** Ein Drittel behält das Protokoll (32 bis 34 %, je nach Stufe, an 16 Pools der Chain gelesen am 31.12.2026). Die APR in der
  App rechnet diesen Teil schon ab.
- **Keine Farm:** Die Position bleibt in deinem Wallet und verdient die Handelsgebühren.
- **Die Seite agni.finance** bekommt die Wallet nicht von selbst: Der Browser der App fragt dich dort erst. Du brauchst sie nicht.

Rechner-Bot: `DEX=agni`.

## Aerodrome (alt) und Velodrome (alt) („Finden“ → „DEXe“, ab 2.3.3)

Aerodrome und Velodrome sind in **Aero** aufgegangen. Ihre alten Pools gibt es weiter, und in vielen wird noch kräftig gehandelt:
**Aerodrome (alt)** auf **Base** (drei Generationen von Verträgen, zusammen rund 160 Pools mit Geld), **Velodrome (alt)** auf **OP Mainnet,
Ink und Unichain**. Ab 2.3.3 verwaltet der Bot dort Positionen, neue und solche, die du noch von früher hast.

- **Rewards gibt es dort keine mehr.** Die alten Gauges zahlen seit dem 22.10.2026 nichts. Eine Position verdient ihren Anteil an den
  **Handelsgebühren**, und zwar nur, wenn sie **nicht** gestaked ist. Staken bietet die App dort deshalb nicht an.
- **Liegt deine Position noch im alten Gauge,** verdient sie nichts. Hole sie auf aerodrome.finance bzw. velodrome.finance heraus, dann
  findet die App sie. Trägst du vorher ihre Nummer ein, sagt die App, dass sie noch im Gauge liegt.
- **Vorsicht auf den beiden Seiten:** Ihre Adressen waren schon zweimal in den Händen von Betrügern (im November 2023 und im November
  2025); wer dort eine Transaktion bestätigte, verlor sein Guthaben. Der Browser der App fragt dich deshalb erst, ob die Seite die Wallet
  benutzen darf, und weist darauf hin. Zum Anlegen, Rebalancen und Auflösen brauchst du die Seiten nicht.
- **Die Gebühr ändert sich:** Wie bei Aero setzt ein Modul sie laufend neu. Die Karte zeigt die, die der Pool gerade nimmt.
- **Eine Nummer reicht:** Auf Base haben die drei Generationen eigene Position-Manager, und jeder zählt ab 1. Die App sucht selbst, in
  welchem die Nummer dir gehört. Nur der Rechner-Bot braucht die richtige: Steht beim NFT der Vertrag `0x8279…5b72`, ist es
  `DEX=aerodrome`, bei `0xa990…D55F` `DEX=aerodrome-2`, bei `0xe1f8…8b53` `DEX=aerodrome-3`. Velodrome: `DEX=velodrome`.

## QuickSwap V3 und Camelot V3 („Finden“ → „DEXe“, ab 1.11.0)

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

## Pharaoh V3 („Finden“ → „DEXe“, ab 1.12.0)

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

## Blackhole CLMM und Thena Integral („Finden“ → „DEXe“, ab 1.13.0)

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

## up. auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.18.0)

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

## Ramses V3 auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.21.0)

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

## Fables auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.34.0)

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
Registry und dem Stream (`npm run e2e:fables-fork`, siehe [Für Entwickler](../notes/entwickler.md)); an einer echten Position und mit echtem
Geld noch nicht.

## Nest auf HyperEVM („Finden“ → „DEXe“, ab 1.36.0)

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

## KittenSwap auf HyperEVM („Finden“ → „DEXe“, ab 1.37.0)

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

## Hybra auf HyperEVM („Finden“ → „DEXe“, ab 1.38.0)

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

## Supernova auf Ethereum („Finden“ → „DEXe“, ab 1.39.0)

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

## Alandale auf der Robinhood Chain („Finden“ → „DEXe“, ab 1.40.0)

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

## Weitere Chains (ab 1.8.0)

Neben den Aero-Chains kennt die App jetzt **BNB Chain, Polygon, Avalanche und Unichain** (Guthaben, Senden,
Tauschen, Positionen von Uniswap, PancakeSwap und SushiSwap, je nachdem, wer dort Verträge hat). Die Dollarpreise
kommen dort aus den Pools von Uniswap V3, Uniswap V4 (ab 1.9.0, so auch auf Unichain) und PancakeSwap V3 (auf
Ethereum, Arbitrum und Robinhood Chain zusätzlich zu Aero). Gas bezahlt man mit BNB, POL bzw. AVAX.

Was der Bot wo verwalten kann (ab 1.10.0):

| Chain | DEXe für den Bot |
|---|---|
| Base | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Aerodrome (alt) (neu in 2.3.3) |
| Ethereum | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Supernova (neu in 1.39.0, NOVA in der Farm), CommunityV3 (neu in 2.3.3) |
| Arbitrum | Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Camelot V3 (neu in 1.11.0) |
| OP Mainnet | Aero, Uniswap V3 und V4, SushiSwap V3, Velodrome (alt) (neu in 2.3.3) |
| Robinhood Chain | Aero, Uniswap V3 und V4 (neu in 1.10.0), up. (neu in 1.18.0), Ramses V3 (neu in 1.21.0), Fables (neu in 1.34.0), Alandale (neu in 1.40.0, LUTE für die Wallet), PancakeSwap V3 (neu in 1.54.0), SushiSwap V3 (neu in 2.3.3) |
| BNB Chain | Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, Thena Integral (neu in 1.13.0) |
| Polygon | Uniswap V3 und V4, SushiSwap V3, QuickSwap V3 (neu in 1.11.0) |
| Avalanche | Uniswap V3 und V4, Pharaoh V3 (neu in 1.12.0), Blackhole CLMM (neu in 1.13.0) |
| Unichain | Uniswap V3 (neu in 1.10.0) und V4, Velodrome (alt) (neu in 2.3.3) |
| Ink | Aero, Uniswap V3 und V4 (neu in 1.23.0), Velodrome (alt) (neu in 2.3.3) |
| X Layer (neu in 1.23.0, Gas in OKB) | Uniswap V3 und V4 |
| Mantle (neu in 1.24.0, Gas in MNT) | Fluxion, Agni (neu in 2.3.3) |
| HyperEVM (neu in 1.25.0, Gas in HYPE) | Project X, HyperSwap V3, Ramses V3 (mit RAM-Rewards an der Position), Nest (neu in 1.36.0, NEST für die Wallet), KittenSwap (neu in 1.37.0, KITTEN in der Farm), Hybra (neu in 1.38.0, HYBR im Gauge), Uniswap V3 und V4 (neu in 2.3.3) |
| Arc (Gas in USDC) | Aero, Uniswap V3 und V4 (neu in 2.3.3) |

„Position anlegen“ (Tausch, Anlegen, Staken) ist mit den echten Verträgen auf Kopien der Chains geprüft (Base,
BNB Chain, Polygon, Arbitrum, Avalanche, Robinhood Chain, Unichain; Uniswap V3, PancakeSwap, SushiSwap, QuickSwap,
Camelot, Aero; seit 1.21.0 auch Ramses V3; seit 1.25.0 HyperEVM mit Project X, HyperSwap V3 und Ramses V3, seit 1.36.0 auch Nest, seit 1.37.0 KittenSwap, seit 1.38.0 Hybra, seit 1.39.0 Supernova auf Ethereum, seit 1.40.0 Alandale), ohne
echtes Geld. Seit 2.3.3 sind CommunityV3 auf Ethereum, SushiSwap auf der Robinhood Chain, Uniswap auf HyperEVM und Arc, Agni auf Mantle, Aerodrome (alt) auf Base (alle
drei Generationen) und Velodrome (alt) auf OP Mainnet, Ink und Unichain statt auf einer Kopie an der echten Chain durchgespielt: Anlegen, Tauschen, Gebühren und Auflösen in einem einzigen simulierten Aufruf, gesendet wird dabei nichts. Project X, HyperSwap, KittenSwap, Hybra, Supernova und Alandale haben auf der Chain keinen Quoter: Die App rechnet Kurse dort mit ihrem eigenen
Quoter (siehe Ramses V3 auf der Robinhood Chain).

Solana (ab 1.21.0) ist keine Chain für den Bot: Die App hat dort eine Wallet zum Halten, Senden und Tauschen (siehe
„Solana“ unter „Wallet“). Positionen auf Orca und Raydium verwaltet ab 1.22.0 ein eigener Bot (siehe
„Solana-Positionen“), ab 1.48.0 auch auf Meteora (DLMM), ab 2.4.0 auf Byreal und PancakeSwap.

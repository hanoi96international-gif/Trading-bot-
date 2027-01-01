# ETF & Aktien

[Zurück zur Übersicht](../README.md)

Token, die einen ETF, eine Aktie, einen Korb aus Kryptowerten, Gold, Silber oder einen Rohstoff abbilden, auf den Chains
der App und auf Solana.
**Einen MSCI World zum Kaufen gibt es dort nicht:** Ondo hat „URTHon“ (iShares MSCI World) angelegt, aber bis zum 23.12.2026 kein Stück
ausgegeben; Pools mit diesem Namen sind Fälschungen. Am nächsten kommen Vanguard Total World (VTx, gehandelt fast nur auf
Solana) oder Industrieländer ohne USA (MSCI EAFE: IEFAon, EFAon) zusammen mit einem S&P-500-Token; der MSCI World besteht zu
gut 70 % aus US-Aktien. Wer einen Fonds wie diesen über einen Sparplan beim Broker kauft, besitzt echte Fondsanteile; ein
Token ist nur eine Forderung gegen seinen Emittenten.

**Neu in 2.3.3: Kurse schneller da, und das Geld in allen Pools gezählt**

- **Kurse:** Die App fragt jetzt für alles auf dieser Seite dieselben Quellen: DexScreener, auf Solana Jupiter, auf X Layer GeckoTerminal. Die Token mit dem meisten Geld kommen zuerst, und jede Antwort steht sofort da. Vorher kamen
  Fonds und Metalle von GeckoTerminal, das nur wenige Abfragen in der Minute erlaubt: Das dauerte Minuten.
- **Geld in den Pools:** Was in allen Pools eines Tokens zusammen liegt und gehandelt wird, zählt das eigene Verzeichnis der App (siehe [Pools finden](pools-und-vaults.md)). Es kennt auch Pools, in denen gerade niemand handelt.
- **Der größte Pool jeder Chain** steht auf der aufgeklappten Karte; ein Tipp öffnet ihn zum Anlegen, wenn der Bot ihn verwalten kann, sonst seine Seite.
- **Antwortet eine Quelle nicht,** steht da, welche, und von wann die Zahlen sind. Nach einer Minute fragt die App von selbst noch einmal, und nur nach dem, was fehlt.

**Neu in 2.1.1:** „Pools mit Ertrag“ auf der aufgeklappten Karte zeigt jeden Pool wie im Pool-Finder: Paar, DEX, Gebühr und Chain, darunter die APR je Range über die ganze Breite.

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
  gegen einen Meme-Coin; gezählt werden die 104 Tsd. $ gegen USDG. Auf den jüngeren Chains (Robinhood Chain,
  HyperEVM, Mantle, Ink) zählen nur Pools, in denen die App selbst tauschen kann.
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
HyperSwap V3 und Ramses V3 (siehe [Weitere Chains](dexe.md)).

**Neu in 1.23.0 (X Layer, Ink, Solana):**

- **Gewrappte xStocks** (wSPYx, wQQQx, wSLVx; „Wrapped … xStock“, eine Adresse auf allen Chains) gehören jetzt zum
  Katalog, beim xStock desselben Fonds. Gehandelt werden sie vor allem auf **X Layer** (der Chain von OKX) in
  Uniswap-V3-Pools: am 17.12.2026 WQQQX/USDC 2,5 Mio. $ (12,4 % APR), USDG/WSPYX 2,2 Mio. $ (6,4 %), dazu Paare mit
  Aktien-Token. Auf **Ink** liegen sie in Uniswap-Pools mit USDG (wQQQx 0,5 Mio. $, wSPYx 0,35 Mio. $ in V4, wSPYx/USDG
  0,05 % in V3). Die App kennt dafür die Chain X Layer und Uniswap V3 und V4 auf Ink und X Layer (Adressen aus
  Uniswaps Liste, an der Chain geprüft); der Bot kann dort Positionen anlegen und rebalancen.
- **Solana im Pool-Finder** (siehe dort): auch die Pools der xStocks bei Orca und Raydium (QQQx/USDC 2,3 Mio. $,
  SPYx/USDC 1,9 Mio. $, GLDx/USDC 0,6 Mio. $ …).
- **Warum so viele ohne Pool?** Von 540 Fonds, Metallen und Körben des Katalogs hatten am 31.12.2026 nur 121 einen Pool, in dem der Bot
  Positionen verwalten kann, 87 davon mit zusammen mindestens 10 Tsd. $. Je Emittent ab 10 Tsd. $: Ondo 7 von 138, Reality 0 von 99, Dinari 0 von 78,
  xStocks 4 von 34, Robinhood 8 von 24, bStocks 7 von 21, Backpack 10 von 11, Backed 0 von 9. Bei den Aktien ist es umgekehrt: 387 von 445 haben einen.
  Die meisten Fonds-Token werden beim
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
  mit dem Token als Ziel (siehe [Solana](solana.md) unten).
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
  von DexScreener. Die Aktien kommen aus denselben Quellen. Live in der App (ab 2.3.3): alle Kurse von **DexScreener**, auf
  Solana von **Jupiter**, auf X Layer von **GeckoTerminal**; was in den Pools liegt und was sie verdienen, aus dem eigenen
  Verzeichnis der App. Die App hält die Kurse eine Stunde.
- **Auswahl:** Gruppen Aktien, Welt, USA, Europa, Länder, Branchen, Anleihen, Krypto-ETFs, Krypto-Körbe, Edelmetalle,
  Rohstoffe; Chips „Handelbar“ (nur Token mit mindestens 10 Tsd. $ Liquidität auf einer Chain; seit 1.18.0 nicht mehr
  vorgewählt), „Mit Ertrag“,
  Krypto-Körbe, Edelmetalle, S&P 500; Chain, Fonds, Emittent, Suche (auch nach Ticker, Anbieter, Emittent,
  Bestandteil eines Korbs oder Adresse), Sortierung nach Liquidität, APR, Volumen, Marktwert oder Name.
- **Karte:** Kurs, Liquidität, Volumen, Marktwert, Emittent, welchem Fonds er folgt (oder „Korb“), Anbieter, der
  Korb, die Chains mit ihrem größten Pool (antippen öffnet ihn), die Liquidität auf Solana, die Pools mit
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

# Sind alle ETFs, Krypto-Körbe, Aktien, Wertpapiere und Edelmetalle erfasst? (22.12.2026)

Frage des Nutzers vom 22.12.2026. Verglichen wurden die Listen der App (Stand 1.65.0) mit CoinGecko (4.012 Token der
Emittenten), Jupiters geprüfter Liste, DexScreener, DefiLlamas Pools, allen Märkten von Hyperliquid und den Verträgen von
Robinhood und Coinbase.

**Ergebnis: nein.** Es fehlten vor allem Aktien und fast alles auf Solana. Die Lücken schließt 1.66.0.

## Was fehlte und was 1.66.0 daraus macht

| Lücke | Lösung |
|---|---|
| 353 Solana-Pools mit Aktien-Token (62,8 Mio. $) standen im Pool-Finder als „Krypto“ | `stock-tokens.ts`, `pools.ts`: jetzt 303 Pools „Aktien“ und 35 „ETF“ |
| Aktien gab es im Reiter „ETF“ gar nicht | Gruppe „Aktien“, 384 Einträge (366 Aktien, 18 vor dem Börsengang) |
| Emittenten Backpack, PreStocks, Tessera; xStocks auf Solana | aus Jupiters geprüfter Liste (`scripts/jupiter.mjs`) |
| Fonds nur auf Solana (QQQ, SPY, DRAM, COPX, URA, USO …) | Katalog hat 521 statt 483 Token |
| X Layer: 37 verpackte xStocks mit 16 Mio. $ in Pools (DexScreener kennt die Chain nicht, CoinGecko die Hüllen nicht) | `scripts/wrapped-xstocks.mjs`: Hülle zählt nur, wenn ihr `asset()` ein xStock aus CoinGecko ist |
| Mantle (Fluxion): wTSLAx, wGOOGLx, wNVDAx …; HyperEVM: wNVDAx | ebenso |
| deSPXA, deJAAA (Centrifuge), thBILL, USDY, CETES, TESOURO, WTIC | aufgenommen |
| Gehebelte ETFs waren absichtlich weggelassen | nur gehandelte (13), mit Warnung auf der Karte |
| Hyperliquid-Karte: 158 von 201 laufenden Märkten verborgen | zeigt alle: 224 Märkte am Abend des 22.12.2026 (bis 1.65.0 waren es 43) |
| Coinbase auf Base: Token, die CoinGecko noch nicht führt | an der Chain bewiesen (unten), aufgenommen; neue findet die App selbst |
| Robinhood MNST | aus der Fabrik von Robinhood (`scripts/robinhood-tokens.mjs`) |

**Bleibt mit Absicht draußen:** Fonds nur für zugelassene Anleger (BUIDL, OUSG, USYC, Spiko, JAAA, STAC …), Chains, die die
App nicht hat (Sui, Celo, TON, Plasma, Monad: zusammen unter etwa 1 Mio. $), Pools von Metric, Fälschungen gleichen
Namens (auf der Robinhood Chain MCD „Meridian Capital“ und NET „NetNet“, auf Ethereum GME, MSTR, FXI) und Ondos MCDon auf BNB
Chain (`0x995add4ba29a628a57930a8a185c62ca044ec090`): echt, aber die 59 Tsd. $ lagen in einem Pool gegen einen unbekannten
Token, gegen bekannte sind es etwa 2.600 $. (Seit dem 23.12.2026 liegen in einem V4-Pool 46.523 echte USDT: aufgenommen.)

## Nachgeprüft am 23.12.2026: noch immer nicht alles

Gesucht wurden auch drei bekannte europäische ETFs (iShares Core MSCI World, iShares AI Infrastructure, VanEck Quantum
Computing). Verglichen mit CoinGecko (4.117 Token der Emittenten), Jupiter, den Verträgen von
Coinbase und Robinhood und neu mit **DefiLlamas Liste der „Real World Assets“** (8.987 Einträge, die größte Liste).

- **Die drei ETFs gibt es nicht als handelbaren Token.** (Was am nächsten kommt: nächster Abschnitt.) Spur: Ondo hat für die US-Variante des MSCI World (URTH) den Token **URTHon** angelegt
  (Ethereum `0x3be850ca398e9036a78981d4fbc0338303182f19`, BNB Chain `0xdc8b42d2f2d0a6d4fb0663f8cf53df43f1fd9259`), ausgegeben ist
  keiner (`totalSupply` 0). Er steht im Katalog, damit die Suche nach „MSCI World“ den echten findet.
- **Drei Fälschungen** heißen genauso: Ethereum `0x78a2…5b89` (angeblich 212 Mio. $ im Pool, kein Umsatz) und `0x9e96…eac3`, Robinhood Chain
  `0xa79d…b497`. Echte Ondo-Token sind Proxys mit Ondos Beacon (Slot `0xa3f0ad74…3d50`): Ethereum
  `0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598`, BNB Chain `0xc046b05a920e4b412815934dd8e58904dda73315`, Robinhood Chain
  `0xc6fbc077d53d01f73e3195b2b916fd95555ba222`.
- **Stichproben reichten nicht.** Nach rund 40 Stichproben sah es so aus, als fehle fast nichts. Die ganze Prüfung (jede Adresse, jedes Kürzel)
  fand mehr:
  1. **Alle 1.450 Verträge der Listen** bei DexScreener: 399 haben einen Pool. Fünf standen mit unter 1.000 $ im Katalog und haben jetzt echte
     Pools (CETES auf Base 92.173 $, XAUt0 auf Ink 20.598 $, STT 15.904 $, TGLD 2.481 $, AMKT 1.547 $). Die App las sie nicht, weil sie
     nur Token ab 1.000 $ im Katalog abfragt. Seitdem fragt sie die übrigen einmal am Tag (`askQuiet` in `stock-market.ts`, 42 Abfragen),
     und `--nur-neue` trägt erste Pools ein.
  2. **544 Kürzel aus DefiLlamas Liste** mit Geld in DEXen an Adressen, die der App fehlten: 465 Treffer mit Pool ab 1.000 $, davon 82 echt
     (bewiesen an der Chain: Ondos Beacon, `asset()` der Hülle, Coinbases Nummer, Robinhoods Fabrik, oder in CoinGecko). Nach den Regeln
     unten hatten davon 14 mindestens 5.000 $. Der Rest ist zu klein oder Köder: Rund 29.974 $ gegen „DDD“ stehen bei 24 Token in gleicher Höhe.
- **Umhüllte xStocks auf Ink fehlten ganz** (Uniswap V4 gegen wSPYx, V3 gegen USDG, 53 bis 245 Tsd. $): DefiLlamas Pools kennen sie
  nicht, und nur von dort kamen die Kandidaten. Eine Hülle hat meist auf jeder Chain dieselbe Adresse. `wrapped-xstocks.mjs` probiert
  deshalb jede bekannte auf allen sechs Chains (auch Ethereum und BNB Chain); so kamen auch wTTWOx, wPOPMTx und wXIAOx dazu.
- **Draußen geblieben, obwohl echt:** ST0x auf der Robinhood Chain (wtHOOD, wtDIS, wtSPYM, 5 bis 24 Tsd. $ auf „Up“) und ANTx auf Mantle (Merchant Moe):
  In diesen DEXen tauscht die App nicht.
- **DefiLlamas Seite weist Skripte ab** (403, auch die Datendateien `_next/data`). Sie ist deshalb keine Quelle der Skripte, sondern war
  ein einmaliger Vergleich. Nicht umgehen. Was sie als einzige kannte, steht von Hand in `scripts/weitere-token.mjs`.
- **Auxite** (Gold, Silber, Platin, Palladium auf Base, Pools auf Aero): Kurse passen zum Metall (115,4 $ je Gramm Gold), aber in den Pools
  liegen nur 84 bis 489 $ USDC. Kaufen geht, verkaufen kaum; das steht in der App am Token.
- **SGLD** („Syncrate Gold“, Base, Uniswap V4): bei DefiLlama 265 Tsd. $, im Pool sind es 3.169 $, ausgegeben 191 Stück, Herausgeber
  nicht prüfbar. Ausgelassen.

## Pools mit Ertrag auf Welt-, KI- und Quanten-Fonds (23.12.2026)

Der Nutzer will vor allem **Pools**, die Ertrag bringen, und hielt die Suche zu Recht für zu schmal. Danach durchsucht: CoinGeckos ganze Liste, alle 14.650
Einträge von RWA.xyz (Sitemap), DexScreener mit 104 Fondsnamen und rund 180 Kürzeln samt den Endungen der Emittenten, Jupiters Token nach
70 Themen, DefiLlamas Protokolle der Art „Indexes“ und alle 18.704 Pools, die Seiten der Anbieter, an der Chain die Bestände der
Index-Token auf sieben Chains, dazu Websuchen. Skript für die Körbe: `koerbe-suche.ts`.

**Kein echter Pool mit Ertrag** auf VT, URTH, ACWI, IWDA/EUNL, VWCE, EFA, VXUS, auch nicht auf QTUM, QNTM, AINF, AIQ, BOTZ oder DTCR. VTx (Vanguard Total World,
xStocks) kaufen nur Händler über Jupiter, URTHon ist nicht ausgegeben.

**Was am nächsten kommt** (APR so, wie die App sie ordnet; TVL vom 23.12.2026, 18:28 UTC):

| Thema | Pools |
|---|---|
| Welt | S&P 500: IVVc/USDC Aero Base 355 Tsd. $, SPYx/SOL Meteora 57,7 Tsd. $, SPY/WETH und SPY/USDG Aero Robinhood Chain 116 und 558 Tsd. $; dazu Japan (EWJB), Korea (EWY), Taiwan (EWTB) und China (FXIon) |
| KI | SOXXc/USDC Aero Base 431 Tsd. $, BUILDOUT/USDT Uniswap V4 BNB Chain 217 Tsd. $, POWER 301 Tsd. $, PHOTON 51,6 Tsd. $, ROBOTS 222 Tsd. $, gAIX/USDG 233 Tsd. $, FRONTIER/SOL Raydium 85 bis 91 Tsd. $ |
| Quanten | QUANTUM/SOL Raydium 6,2 Tsd. $; Aktien: IBM/USDC Orca 94 Tsd. $, IBM/USDG 62 Tsd. $, IONQ/USDC Raydium 54 Tsd. $, QUBT/USDC 79 Tsd. $ |

**Neue Körbe, Inhalt an der Chain nachgesehen:**
- **FRONTIER** (DiversiFi AI Frontier, Solana): Anthropic 25 %, SpaceX 23 %, Meta 21 %, Alphabet 19 %, OpenAI 12 %; gedeckt mit rund 310.000 $, 15.084 Halter.
- **QUANTUM** (DiversiFi, Solana): GOOGLx 22 %, NVDAx 20 %, Zcash 17 %, NEAR 17 %, QTC 9 %, IBM 6 %, QUBT 6 %, IonQ 3 %; gedeckt mit 34.667 $, 1.537 Halter. Behält
  0,5 % je Transfer (Token-2022, der Herausgeber kann es ändern), ebenso PRIVACY, JENSEN, CRAMER, MUSK, MAG7, SBF und GTA6.
- **gAIX** (Goldstein, Robinhood Chain): NVIDIA 14 %, Anthropic, SpaceX und Tesla je 12 %, Microsoft, Meta, Amazon und Alphabet je 11 %, Micron 6 %.
- Beide Anbieter sind klein und jung; eine Prüfung ihrer Verträge durch Dritte war nicht zu finden.

**Solana-Pools des Katalogs** (`scripts/solana-pools.ts`, `RWA_SOLANA_POOLS`): alle Pools der Token auf Orca, Raydium und Meteora ab 1.000 $, an der Chain gelesen.

**Angebote der Händler über Jupiter (RFQ), gebaut mit 1.69.0** (`src/solana/rfq.ts`). Entwurf vom 23.12.2026: `GET lite-api.jup.ag/ultra/v1/order` mit
`excludeRouters=metis,iris,dflow,okx`, nur `swapType` „rfq“. Das Angebot gilt etwa 54 s, zwei Unterschriften. Zulassen dürfte die App nur ComputeBudget,
`createIdempotent` des Token-Kontos und genau eine Anweisung von `61DFfeTKM7trxYcPQCM78bJ794ddZprZpAwAnLiwTpYH` mit den Daten
`a860b7a35c0a28a0` + Betrag hinein, Betrag heraus, Ablauf, Gebühr; abgeschickt wird mit `POST /ultra/v1/execute`. Ondo handelt nur gegen USDC. Von 100 $
kamen hin und zurück an: AIQon 99,66, BOTZon 99,66, DTCRon 99,67, QTUMon 99,64, IVVon 99,70, VTx 99,62.

Gemessen beim Bauen (24.12.2026, echte Angebote, nur simuliert, nichts gesendet):
- **xStocks:** genau vier Anweisungen (Rechenbudget zweimal, `createIdempotent`, `fill`), keine Adresstabellen. Konten von `fill`: Wallet, Händler, Konto der Wallet
  hinein, Konto des Händlers hinein, Konto der Wallet heraus, Konto des Händlers heraus, Token hinein + Programm, Token heraus + Programm, System. SOL statt
  Konto: die Adresse des Programms selbst.
- **Ondo:** Der Händler lässt die Anteile im selben Schritt ausgeben (GM-Programm `XzTT4XB8…`, `jupgfSgf…`, Keccak, eine Adresstabelle). Die Wallet steht trotzdem nur
  in `createIdempotent` und `fill`. Deshalb prüft die App nicht die Liste der Programme, sondern in welchen Anweisungen die Wallet vorkommt.
- **Händler ohne Bestand:** Bei VTx und VTIx hatte der Händler 0 bis 0,05 Stück und holt sie erst nach der Unterschrift; die echte Transaktion lässt sich vorher
  nicht simulieren („insufficient funds“). `withAmountOut` simuliert sie mit dem vorhandenen Bestand.
- **Kurse:** Jupiters `usdPrice` ist bei Fonds ohne Pool alt (VTIx 5,8 % daneben). Das Angebot nennt mit `inUsdValue`/`outUsdValue` den Marktwert.
- **Katalog:** 159 Token ohne Pool gefragt, 152 handelbar, 55 davon nur zu Börsenzeiten (`Trading is not available outside of market hours`), ohne Angebot
  FGDLx, USPXx, TBLLx; IWMon ließ sich nur kaufen. 100 $ hin und zurück meist 0,30 bis 0,36 %, VTx 0,85 %.
- Nie mit echtem Geld: `POST /ultra/v1/execute` ist nur nachgespielt.

## Was der Sparplan kaufen kann (23.12.2026, für 1.67.0)

Gemessen mit dem Code der App, je Token 100 $ eines Stablecoins, Verlust gegen den Kurs der App. Skripte: `kaufbar.ts <chain> [Betrag]
[Mindestliquidität]` (`ALLE=1`, `NUR=SYM,SYM`, `STABLES=3`, `ZUGLEICH=1` bei 429) und `kaufbar-solana.ts [Arten] [ab] [Anzahl]` (hin und zurück, je Weg die
Hälfte). Velora fehlt in der Sandbox (Host gesperrt), in der App kommt es dazu.

| Chain | höchstens 3 % Verlust | Bemerkung |
|---|---|---|
| Base | 73 von 77 | MAG7 86 % (fast leerer Pool), wtWEN, wtPLBY, wtDNUT dünn |
| BNB Chain | 76 von 85 | der Rest ab 3 bis 9 %; SNXXB und BIGOD ohne brauchbaren Kurs |
| Ethereum | 45 von 54 | MUx, AAPLx kein Weg; SGOVon, ETHAon kein Kurs |
| Robinhood Chain | 83 von 105 vor den neuen Wegen | danach auch NBIS, HAS, SONY, SPOT, gAIX, gHOOD, DKNG, QCOM, DDOG, ZM, EWY, SPYon, TSLAon; weiter über 3 %: SOXX 6,6, RKLB 8,6, IREN 3,2, HPE 5, P 4, WYFI 6; AAPLon, MSTRon, GDX nicht nachgemessen (429) |
| X Layer | 29 von 38 (vor den neuen Wegen 20) | AVGOx, HOODx, TSMx, INTCx, wASMLx, AMDx haben entgegen der Liste fast leere Pools (50 bis 99 %), SLVx 10, AMZNx 3,5, wMRVLx kein Weg |
| Ink | 7 von 11 vorher | danach auch QQQx, MSTRx, ANTx; XAUt0 nicht |
| Mantle, HyperEVM, Arbitrum, Avalanche | 10 von 10, 10 von 10, 6 von 6, 1 von 1 | |
| Polygon | 1 von 3 | DCI und ETH2x-FLI-P ohne verlässlichen Kurs |
| Arc | 0 von 1 | XAUM kein Weg |
| Solana | 63 von 64 mit höchstens 2 % | geprüft: alle 24 Fonds und Körbe der Auswahl, die 40 größten Aktien und Metalle; VTIx 11 % |

**Ursachen, die behoben sind:**
- Uniswap-V4-Pools mit ungewöhnlicher Gebühr oder Hook kannte der Tausch nicht (`candidateKeys` = vier übliche Gebühren). Jetzt kommen sie von DexScreener
  (`token-pairs`), der Schlüssel vom PositionManager oder aus dem Ereignis `Initialize`.
- Auf X Layer handeln Aktien gegen xBTC, xETH, wSPYx, PAXGy. DexScreener kennt diese Pools nicht (leere Antwort), GeckoTerminal schon. Der Kurs der App kam
  dort aus vergessenen Pools gegen USDC (wCRCLx 67,19 statt 46,79 $).
- **Welcher Stablecoin zahlt, macht auf X Layer viel aus:** Alle 29 gehen am besten mit USDG, manche nur damit, zum Beispiel BMNRx, LLYx, wGSx (mit USDC
  kein Weg: es wären drei Pools hintereinander). Das Formular zeigt es rot und rät zu einem anderen Token zum Zahlen.

**Welt-ETF:** kein Sparplan möglich. VTx hat keinen Pool (nur Händler über Jupiter), URTHon ist nicht ausgegeben.

## Coinbase auf Base: Die Adresse beweist den Herausgeber

Coinbases Aktien sind B20-Token, Bases eigener Standard: Eine in die Chain eingebaute Fabrik (`0xb20f…0000`) legt sie an und
leitet jede Adresse aus Variante, **aufrufendem Vertrag** und einem Salz ab. Coinbases Vertrag
(`0x4ba3e29e254f25e94e61c4c9d67b37027331534d`) nimmt als Salz eine laufende Nummer:

    Adresse = 0xb200000000000000000000 + erste 9 Bytes von keccak256(abi.encode(0x4ba3…534d, Nummer))

Geprüft mit allen 573 Token bis Nummer 576 (18, 139 und 254 sind leer) und den 34, die CoinGecko als Coinbase führt. Name,
Symbol und `contractURI` beweisen nichts, die schreibt jeder in seinen Token. `isB20Initialized(address)` der Fabrik sagt, ob
es den Token schon gibt: Damit liest die App die höchste Nummer (`newestCoinbaseNumber`, zwei Aufrufe).

Von den Kandidaten der ersten Suche sind alle echt. IVVc, IQQc, SOXXc, CRWVc, UBERc, SNOWc, GMEc, NOWc, WDCc und ADBEc
stehen in den Listen. Alles Weitere sucht die App einmal am Tag selbst: alle ungelisteten Nummern bei DexScreener, ab 1.000 $
in einem echten Pool erscheint der Token mit dem Hinweis „neu auf Base gefunden“ (am 22.12.2026 so gefunden: RDDTc, 1.900 $).
(`coinbase-auf-base.mjs` in diesem Ordner ist der Versuch davor, ohne Beweis; ersetzt durch `scripts/coinbase-tokens.mjs`.)

## Welche Pools zählen (DexScreener)

Regeln in `src/screener.ts`, für App und Skripte gleich. Alle Zahlen vom 22.12.2026.

1. **Nur Pools gegen einen Token, den die App kennt**, und höchstens mit dem Zehnfachen dessen, was vom gefragten Token
   darin liegt. Gegen Aktien-Token werden hunderte Meme-Coins gehandelt (AMC auf der Robinhood Chain: 850 Tsd. $ gegen
   „MEME“, 104 Tsd. $ gegen USDG), und in manchen Pools liegt fast nichts von der Aktie (deJAAA auf Base: 201 Tsd. $, davon
   6 $ vom Fonds; MSTRon 8 Mio. $ „DDD“ gegen 1 $). An 87 Aktien-Token von Hand geprüft: Unbekannte Gegenseiten sind
   durchweg Meme-Coins und Köder.
2. **`tokens/v1/<chain>/<Adressen>` nennt je Token nur einen Pool, oft nicht den besten.** Bei 27 von 228 Aktien-Token hatte
   der genannte weniger als die Hälfte des größten (AMZNc 29 Tsd. $ statt 1,8 Mio. $, BNCB 97 Tsd. $ statt 1,9 Mio. $). Die
   App fragt deshalb zweifelhafte Token und solche mit weniger als der Hälfte der bekannten Liquidität einzeln nach
   (`token-pairs/v1`, alle Pools; höchstens 60 je Lauf). Die Skripte lesen bei Aktien und Fonds immer alle Pools.
3. **Auf Base verzählt sich DexScreener bei Pools von Aero:** ADBEc 939 $ statt 210 Tsd. $, CRWVc 156 $ statt 210 Tsd. $,
   ebenso GMEc, UBERc, SNOWc, NOWc und WDCc (der Besitzer zieht dort etwa stündlich alles ab und legt es sofort wieder an).
   `withReserves` liest deshalb die Bestände aus den Token-Verträgen (`balanceOf` des Pools, ein Aufruf über Multicall3) und
   nimmt sie nur, wo DexScreeners Preise zu seiner eigenen Summe passen. Auf anderen Chains stimmten alle bis auf einen von
   etwa 190 Pools; der öffentliche Knoten der Robinhood Chain drosselt bei so vielen Fragen (HTTP 429). Darum nur Base.
4. **Metric nennt manchmal einen erfundenen Preis** (7 von 43 Pools: das Verhältnis der Bestände, NVDAB zu 7.875 $ statt
   136 $). Solche Pools zählen nicht (`priceUnknown`).
5. **Chains ohne Aggregator** (Robinhood Chain, HyperEVM, Mantle, Ink, Arc): Es zählen nur Pools der DEXe, in denen die App
   selbst tauscht (`OWN_DEXES_CHAINS`, `appDex`). Sonst stünde „Kaufen“ an einem Token, den der Swap nicht kaufen kann.

Folge für die Listen: SPYSHIELDon, YLD8on, XGLD, MAG7Xon, BNOon und XAUt0 auf Polygon stehen jetzt ohne Liquidität da, deJAAA auf
Base mit 56 $. Zehn Aktien haben weniger als 1.000 $ in echten Pools (AAPLon und andere von Ondo auf BNB Chain, RGTI, SOUN …) und
bleiben mit dem Hinweis „Noch kein DEX-Pool“ in der Liste.

## Die Fonds-Seite an echten Daten gemessen (01.01.2027)

`notes/aktien-etf/fonds-seite-messen.ts` öffnet die Seite wie das Handy (Verzeichnis geladen, sonst nichts) und fragt zum Vergleich GeckoTerminal (`GECKO=1`).
- **Alle Kurse des ersten Bildschirms (8 Karten) nach 4,2 statt 14,7 Sekunden.** Die Karten selbst waren schnell, aber XAUt und TSLAon warteten: Die Sammelantwort von DexScreener nennt für sie einen Pool mit wenig Geld, deshalb fragt die App sie einzeln nach, und diese Fragen standen am Ende der Schlange, hinter 33 anderen. Jetzt stehen sie dort, wo das Geld des Token sie hinstellt, und die Reihenfolge richtet sich nach dem Verzeichnis von heute statt nach der mitgelieferten Liste.
- Eine ganze Runde: 45 Sekunden, 89 Anfragen, keine blieb ohne Antwort.
- **Kurse gegen GeckoTerminal:** 70 verglichen, 60 bis 2 % gleich, 69 bis 5 %. Der eine darüber ist ANTx (7,7 %), ein Token ohne Börsenkurs (Firma vor dem Börsengang), der in jedem Pool anders steht. Gemessen am Feiertag: Die Börsen hatten zu, Aktien-Token laufen dann je Pool um 1 bis 3 % auseinander.
- **34 Token mit Geld, aber ohne Kurs, die 25 größten nachgesehen:** In ihren Pools handelt niemand (Umsatz 0), oder ein Hook redet mit, oder es ist ein Pool von Metric mit erfundenem Preis (Regel 4 oben: AAPLx auf Ethereum zu 1.610 $, MUx zu 4.168 $). Die Karte sagt „kein Kurs“ und nennt das Geld.
- **57 Token mit einem Pool ab 1.000 $ bei DexScreener, aber nicht im Verzeichnis, die 25 größten nachgesehen:** 24-mal „Gebühr zu hoch“, also mit Absicht draußen; der Pool von PGOLD auf Arbitrum liegt neben dem Markt.

## Hyperliquid

`POST /info {"type":"perpConciseAnnotations"}` nennt zu jedem HIP-3-Markt Kategorie, Anzeigename und Stichwörter. Die Karte
nimmt zuerst die Tabelle in `src/hyperliquid-funds.ts` (Name, Einheit, Hinweis), sonst die Kategorie: So erscheinen neue
Märkte ohne Update. Coins bleiben draußen. Gut zu wissen:
- **ANT** (XYZ) ist der Kurs einer Aktie von Anthropic, **ANTH** (EntropyIO) der Wert der ganzen Firma in Mrd. $, ebenso OAI
  (OpenAI, vor dem Börsengang). Indizes stehen in Punkten, Zinsen in Prozent.
- Aktien am Spotmarkt (HyperCore) zählen nur über ihre Token-Id. NVDAX, SKHYX, MUX und ANTX kommen von derselben Adresse wie
  SPYX und QQQX (xStocks); EQNVDA, EQMU, EQSPCX und EQANT von EQX, wenig bekannt.

## Listen neu erzeugen

Ganz neu, alle mit demselben Ordner als Zwischenspeicher (frisch gut eine Stunde: CoinGecko lässt nur wenige Abfragen in der
Minute zu):

```bash
NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs <ordner>
NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs <ordner>
NODE_USE_ENV_PROXY=1 node scripts/solana-liste.mjs <ordner>
```

Nur neue Token von Coinbase und Robinhood nachtragen, ohne CoinGecko (Minuten; die Token-Liste liest dabei auch die
Liquidität neu, der Katalog der Fonds behält seine und trägt alle neuen Pools seiner Token ein):

```bash
NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs --nur-neue <neuer ordner>
NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs --nur-neue <derselbe ordner>
```

Danach `COINBASE_LAST_NUMBER` in `src/coinbase-tokens.ts` auf die höchste Nummer setzen (`npx tsx scripts/coinbase-tokens.mjs`
zeigt sie) und `notes/aktien-etf/uebersehene-pools.ts` ansehen (Pools mit Aktien-Namen an unbekannten Adressen).

## Quellen

CoinGecko, Jupiter, DexScreener, DefiLlama, Hyperliquid, Base (22.12.2026).
- B20 und die Fabrik: <https://raw.githubusercontent.com/base/base-std/main/src/interfaces/IB20Factory.sol>,
  <https://docs.base.org/specifications/b20/tokenized-stocks-on-base>,
  <https://docs.base.org/specifications/b20/launch-a-b20-token>, <https://docs.chainstack.com/docs/base-b20-token-standard>.
- Coinbase: <https://crypto.news/coinbase-adds-six-tokenized-stocks-after-228m-debut/>; nicht für Personen in den USA:
  <https://crypto.news/coinbase-tokenized-stocks-go-live-on-base-with-backing/>.
- Backpack: <https://learn.backpack.exchange/articles/what-is-backpack-securities>. PreStocks:
  <https://solanacompass.com/projects/prestocks>, <https://sacra.com/c/prestocks/>. Tessera:
  <https://www.coingecko.com/en/categories/tokenized-pre-ipo-stocks>.
- Centrifuge (frei handelbar, Ausgabe und Rücknahme zum Fondspreis nur für zugelassene Teilnehmer außerhalb der USA):
  <https://centrifuge.io/blog/despxa-on-base> (nur über die Suche gelesen, der Host ist in der Umgebung nicht frei),
  <https://docs.centrifuge.io/developer/protocol/features/token-compliance/>.
- Verpackte xStocks: an der Chain gelesen (`convertToAssets`, X Layer, 22.12.2026: 1 wSPYx = 1,0098 SPYx, 1 wNVDAx = 1,0028
  NVDAx), <https://defillama.com/rwa/asset/wNVDAx>.
- Anthropic und OpenAI auf Hyperliquid: <https://entropyguides.com/guides/trading/anthropic-pre-ipo-perp>,
  <https://perpys.com/learn/anthropic-on-hyperliquid/>, <https://bitquery.io/investigations/anthropic-pre-ipo-trading-hyperliquid>,
  <https://fourweekmba.com/ai-openais-pre-ipo-perp-rose-8-4-since-astra-to-about-1-42t/>.

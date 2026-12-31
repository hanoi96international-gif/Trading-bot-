# Aktien, ETFs, Metalle, Körbe: wer gibt die Token aus, und woran erkennt man die echten? (Stand 31.12.2026)

Aufträge des Nutzers (30.12.2026): „ETFs und Aktien fehlen ebenso noch / Stelll bitte endlich sicher dass wirklich alle Pools gefunden werden / … / Fremdwöhrngen, Aktien, Rohstoffe, Edelmetall, krypto baskets. Etf etc / Wirklich alles !“,
„21shares hat meiner Meinung nach auch ETFs und Aktien Token auf DEX genauso wie Robin hood und Coinbase etc / Ich bin mir sicher du hast immer noch nicht alle Quellen“ und „Wir verlassen uns zu sehr auf coingecko und das halte ich für keine gute Lösung“.

Ein Name beweist nichts: Jeder kann einen Token „Tesla xStock“ nennen. Hier steht, woran man an der Chain selbst sieht, dass ein Token vom Herausgeber kommt, was der App noch fehlt und welche Token sie nie zeigen darf.

**Im Code seit dem 31.12.2026** (Branch, noch nicht auf `main`): `scripts/herausgeber.ts` (Bücher, Fabriken, Bauplan und Wallet als Zeugen; 14 Gegenproben) und `scripts/xstocks.ts`; `scripts/neue-token.ts` sieht damit bei jedem Lauf des Pool-Verzeichnisses die Token aus den gefundenen Pools nach, statt CoinGecko zu fragen.
Im ersten Probelauf kamen so 35 Token dazu (124 statt 89), darunter fast alle aus der Tabelle unten. OpenStocks ist als Herausgeber eingetragen (`src/rwa.ts`). **Es fehlen noch** die festen Einträge in den Listen der App (nur was dort steht, kaufen die Bots).

## Ergebnis

Alle 24.575 Token, die auf den 14 Chains in Pools ab 500 $ liegen und die die App nicht kennt, wurden angesehen. **Nur 54 davon hängen am Bauplan eines Herausgebers** (Tabelle unten), zusammen mit kleinen Beträgen. Die Token-Listen der App sind also fast voll. Was fehlt, sind vor allem **Pools** von Token, die sie längst kennt
(`notes/pool-suche/README.md`), dazu Solana. Neu ist ein Herausgeber, **OpenStocks**; **Flap** entpuppte sich als Anbieter zweier Körbe bei Reserve.

## So findet man sie

1. **Der Bauplan sagt, wen man fragen muss.** Ein Herausgeber macht alle seine Token auf einer Chain nach einem Bauplan (Beacon oder Logik-Vertrag, zwei feste Speicherplätze nach EIP-1967). `baken.ts` liest beide für Tausende Token in 1 bis 4 Sekunden je Chain: Für einen einzelnen `eth_call` bekommt jeder Token ein winziges Leseprogramm als Code
   (Überschreiben des Zustands, nichts wird gesendet), 250 Token je Aufruf. Auf allen 14 Chains gemessen, keiner blieb stumm.
   **Das allein ist kein Beweis:** Jeder kann einen eigenen Token auf den Bauplan eines anderen zeigen lassen.
2. **Ein Zeuge bestätigt.** In dieser Reihenfolge:
   - **Der Herausgeber führt selbst Buch** (ein Aufruf, ja oder nein): Ondo `gmTokenAccepted(address)` auf Ethereum `0x2c158bc456e027b2affccadf1bdbd9f5fc4c5c8c` und BNB Chain `0x91f8aff3738825e8eb16fc6f6b1a7a4647bdb299`; Dinari `isTokenDShare(address)` auf Arbitrum `0xb4ca72ea4d072c779254269fd56093d3adf603b8` (74 von 78 bekannten; zur verpackten Form `.dw` sagt es nein, die beweist die Fabrik: 216 dort, 165 auf Ethereum) und
     Ethereum `0x60b5e7eecb2aee0382db86491b8cffa39347c747` (50 von 78; neuere macht dort eine Wallet direkt).
   - **Die Adresse verrät die Fabrik:** Der n-te Vertrag, den eine Fabrik mit CREATE macht, hat eine Adresse, die sich ausrechnen lässt, und ihr Zähler sagt, wie viele es gibt. Anchored `0x500769f4544c5cc75436a615101f27ff4350469a` (Ethereum, BNB Chain, Base, Arbitrum, Robinhood Chain; Zähler 122), Reality
     `0x3e3d9bab75179713792be8a39c3ec28d135a4130` (Arbitrum, 756), Dinaris zwei Verträge oben (433). **Ondo auf Robinhood Chain** `0x834932218bc3ccc9fca0c774635f8d093875b3e7` (Zähler 18; alle 11 bekannten sind ihre Kinder). xStocks: `scripts/xstocks.ts`. Coinbase: `src/coinbase-tokens.ts`.
   - **Die Liste der Ereignisse:** Robinhood (`scripts/robinhood-tokens.mjs`, Fabrik `0x4783c67b63de2b358ac5951a7d41f47a38f3c046`).
   - **Die eigene Liste im Netz:** Ondo (`raw.githubusercontent.com/ondoprotocol/ondo-global-markets-token-list/main/tokenlist.json`, 982 Token).
   - **Die Wallet, die den Token gemacht hat** (GoPlus, Feld `creator_address`; höchstens eine Anfrage je 2,2 Sekunden, sonst Fehler 4029), siehe nächste Tabelle.
   - **CoinGeckos Name zu dieser Adresse** nur als letztes. Reicht nichts davon, bleibt der Token „unbekannt“ und wird gemeldet, nicht gezeigt.
3. **Gegenprobe:** Jeder Token, den die App schon kennt, muss so erkannt werden, und ein fremder mit gleichem Namen nicht.

### Baupläne (Beacon oder Logik)

| Herausgeber | Chain | Adresse |
|---|---|---|
| Ondo | Ethereum | `0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598`, `0x4599aa6779223849e5058f917ed89c83da0864cd` |
| Ondo | BNB Chain | `0xc046b05a920e4b412815934dd8e58904dda73315`, `0x16ba2c6cdcdca14a6e071255a7cf28318ba193d8` |
| Ondo | Robinhood Chain | `0xc6fbc077d53d01f73e3195b2b916fd95555ba222` |
| Robinhood | Robinhood Chain | `0xe10b6f6b275de231345c20d14ab812db62151b00` |
| bStocks | BNB Chain | `0x156d6dce9a4f6139a3406f1f021f1a4880de93a3` |
| Anchored | alle fünf | `0xfe296a422b74cb22bb3c507311f0663fd0d95dd8` |
| Reality | Arbitrum | `0x9a570740faf9c77255e389a7bccb7d460a5f4948` |
| Dinari | Arbitrum, Ethereum, Base, Avalanche | `0x15436013850211acf89b656f34b426fdae01dacb`, `0x4062d9cbf85da2913880a3a5641cf05e85774f27`, `0x6aa1bda7e764bc62589e64f371a4022b80b3c72a`, `0xb6319955a01c2e5608f458197bb9afde3690dc6d` |
| Stove | BNB Chain | `0xa858865c09e55962c8674688678f2c518e338392` |
| ST0x | Base | `0x4c2d2d3bf1232bf0d3fb7123007a9b8444637bc8` |
| xStocks | alle (Logik) | `0x65c40d624af3b18c109fbf87b7deff34cdc5f19b`; verpackt: X Layer `0x76c6851ea0b2741eedcbbed240715e8817e85583`, HyperEVM `0x9f5b00929db749a65481b7bfd14bd26d7596ed77` |
| Reserve (Index-DTFs; auch die beiden von Flap) | BNB Chain (Logik) | `0x6f2c6343f997dc9c8c4d96a51cdde9b8283e9a07`; Base `0x6368e66a38bab5a03c4f1be64b9d890305959a10`. Jeder darf dort einen Korb anlegen: Der Bauplan beweist deshalb nichts, die App lernt solche Token nie von selbst |
| OpenStocks (neu) | BNB Chain (Logik) | `0xf00c955954d1f59c671c24d8b3f840c6c65a788c`, Eigentümer `0xd5c0d2fb74cb4b902f9bf08b8065f5ddce9d4dc1` |
| EQX | HyperEVM (Fabrik) | `0x41ef2dc74c356db031ff6487e3610e2db12e9902` |

**Kein Herausgeber, sondern Brücken** (Token vieler Leute am selben Beacon): Base `0x8d2de8d2f73f1f4cab472ac9a881c9b123c79627`, Unichain und Ink `0x3ff72741fd67d6ad0668d93b41a09248f4700560`, Arbitrum `0xe72ba9418b5f2ce0a6a40501fe77c6839aa37333` (47 Token, darunter LON 487 Tsd. $, ESP, RNG, WOO, EQB, PNK),
Robinhood Chain `0x883d9f54f50c9d096b6b3823532fdc8fd8dfa293` (18, darunter BMNRon: Ondos Token von Ethereum, über die Brücke der Chain). Idee: `l1Address()` nennt den Token auf Ethereum, `calculateL2TokenAddress` der Brücke beweist ihn. Ist der bekannt, ist es derselbe Coin.

### Wallets, die Token gemacht haben (GoPlus)

| Herausgeber | Chain | Wallet |
|---|---|---|
| Ondo | Ethereum, BNB Chain | `0x8ddda3d1b193862cc6345d7c91c507ce2de86de2` |
| Ondo | Robinhood Chain | `0x834932218bc3ccc9fca0c774635f8d093875b3e7` (8 von 8 bekannten, auch GOOGLon; keine Wallet, sondern die Fabrik von oben) |
| bStocks | BNB Chain | `0x64fdaf82d69d5a8ab409331e3042042e8a178d53` (9 von 9 bekannten, auch NOKB und INTWB) |
| ST0x | Base | mehrere: `0x21cc8a5fe957a167cb92f12f4e658d755b00be53`, `0xe2d4a7ff2b7bb9f92ad5d1edd438224c1646733c`, `0x691accd4c6dc147e3cf983bcbf3198896e794451`, `0xc4e7263dd870a29f1cfe438d1a7db48547b16888`, `0x8de14e014402c0677b075a69122f94c0425cc179`; wtNVDA `0xb3aa47edbc9a1178b56bb55d1a9e3821845870e8` ist dort **neu**, also kein Beweis allein |
| Stove | BNB Chain | `0x026b37994721d877f2882b31fa7cb8728c372e70` |
| Dinari | Ethereum, Base, Arbitrum, Avalanche | `0xc96fbe547f9cc728dc0a476378fb7bab58069af6`, `0x269e944ad9140fc6e21794e8ea71ce1afbfe38c8`, `0xe044f49a4e341f635622dc88e86919227a1362d5`, `0x1a39a74b9081747971fafc5ada8a7da3302e3853` |
| Flap (Körbe bei Reserve) | BNB Chain | `0x57d5656b4212af89f0afcc9680a7fb1d08b5c5c9`; Reserves eigene Wallet: `0x8d2aa07f1a245d72b009c344690edd8e22a9e993` |
| OpenStocks | BNB Chain | `0x0b35796712976e0457d2f6050bb4466737b9cf60` |

HyperEVM (chainId 999) kennt GoPlus nicht.

**ST0x** zusätzlich: Jeder verpackte Token hält innen (`asset()`) einen Token mit Eigentümer `0x48ba1371a78e6cc54157c63721756ab444510db3`, auch wtNVDA (20 von 20). Ein Eigentümer lässt sich verschenken, deshalb allein kein Beweis. **CoinGecko** nennt wtNVDA (ST0x), NOKB (bStocks), EQMSFT (EQX), ANTon (Ondo) und aWDH (Anchored) mit genau diesen Adressen.
bStocks: Die Wallet macht die Token nicht selbst (weder Kinder noch Enkel ihrer Adresse), die Fabrik dazwischen ist noch unbekannt.

## Fehlende Token am Bauplan eines Herausgebers

Geld = alles, was in Pools des Token liegt, auch die Gegenseite. ANTon, AMCon und BZon (Ondo) sowie ANTx stehen seit dem 30.12.2026 in der Token-Liste. xStocks und Anchored lassen sich an der Adresse nachrechnen, GMEon und SNAPon hat Ondos Vertrag bestätigt; bei den übrigen fehlt der Zeuge noch.

| Herausgeber | Chain | Symbol | Name | Adresse | Geld in Pools ($) |
|---|---|---|---|---|---|
| Anchored | BNB Chain | aWDH | Waterdrop Inc aStock | `0x6458d4844ccaad06dbf566d1df93d8815f89d9b0` | 15.001 |
| Flap | BNB Chain | FQI | Flap Quantum Index | `0xf9973eb58045da17066bc8fc4807602852547777` | 211.033 |
| Flap | BNB Chain | FMUSK | Flap Elon Musk Index | `0xfe1049935c793a8ba171ea5f2e2c5562bed07777` | 180.955 |
| Ondo | BNB Chain | ANTon | Anthropic (Ondo Tokenized) | `0x343ccbc9f8409f862008b7abebfff20ecf935c75` | 1.642 |
| Ondo | Ethereum | AMCon | AMC Entertainment (Ondo Tokenized) | `0x592643a667633bca51cb2387c98b6de6ce549a45` | 2.164 |
| Ondo | Ethereum | GMEon | GameStop (Ondo Tokenized) | `0x71d24baeb0a033ec5f90ff65c4210545af378d97` | 2.047 |
| Ondo | Ethereum | BZon | Kanzhun (Ondo Tokenized) | `0x858e985126543b5a066c4e8a5dab0249c1d683f7` | 1.810 |
| Ondo | Ethereum | SNAPon | Snap (Ondo Tokenized) | `0xb2924278cc92e60db9b673d6a311d7a331dd703d` | 1.780 |
| Ondo | Ethereum | PLUGon | Plug Power (Ondo Tokenized) | `0xe7ee911172bdd557b9ab6be7701f86bbc8fd772e` | 1.570 |
| Ondo | Ethereum | HOODon | Robinhood Markets (Ondo Tokenized) | `0x998f02a9e343ef6e3e6f28700d5a20f839fd74e6` | 1.186 |
| Ondo | Ethereum | OPENon | Opendoor Technologies (Ondo Tokenized) | `0xb22d83e228c4266075ec75c32acc3bc059b6f248` | 920 |
| Ondo | Ethereum | RGTIon | Rigetti Computing (Ondo Tokenized) | `0xfdfdf5db2f4a72cb754ffa8896ea012dc2cc0f5e` | 831 |
| Ondo | Ethereum | ETNon | Eaton (Ondo Tokenized) | `0x9b56f5ed5a94ae3266b7ff21953e6626f94008f1` | 813 |
| Ondo | Ethereum | KEYSon | Keysight Technologies (Ondo Tokenized) | `0x1e328bbcd67e1bbee198bb3f90e764812e6e0ac9` | 555 |
| Ondo | Ethereum | OUSTon | Ouster (Ondo Tokenized) | `0x67a47353d5449fc24088190c44247d4d4e296073` | 545 |
| Ondo | Ethereum | BACon | Bank of America (Ondo Tokenized) | `0x576e9ca70e3a040c00d8139b0665a2b7b7b64844` | 537 |
| Ondo | Ethereum | BTGOon | BitGo Holdings (Ondo Tokenized) | `0x510dd21055188eda378714de3bb5591ffa0cc468` | 529 |
| Ondo | Robinhood Chain | GOOGLon | Alphabet Class A (Ondo Tokenized) | `0xe10cc5f0cd0c90322ebeb33e7757b2c9090146dc` | 20.067 |
| Ondo | Robinhood Chain | GMEon | GameStop (Ondo Tokenized) | `0xb094d0d3221d7f7a9f14b0f78c34cd38d7acf6f2` | 3.675 |
| OpenStocks | BNB Chain | oOPENAI | OpenAI | `0xd25b3d6deb9332bb5951c0318d9f357b1f0def71` | 12.551 |
| OpenStocks | BNB Chain | oANTHROPIC | Anthropic | `0x24b518b332543a4e1c3649d063dab199d103760a` | 1.610 |
| Robinhood | Robinhood Chain | FUTU | Futu Holdings • Robinhood Token | `0xeb30663bdff0622ef4e4e5cbb4e975f19f33f51d` | 3.366 |
| Robinhood | Robinhood Chain | CRWD | CrowdStrike Holdings • Robinhood Token | `0xea72ecca2d0f6bfa1394dbbcff85b52cd4233931` | 1.534 |
| ST0x | Base | wtNVDA | Wrapped NVIDIA Corporation ST0x | `0xfb5b41acdba20a3230f84be995173cfb98b8d6e7` | 602 |
| bStocks | BNB Chain | NOKB | Nokia | `0x7c4d7a180d737dd5a70d8065a90e6746a69c37ea` | 2.200 |
| bStocks | BNB Chain | NVDLB | GraniteShares 2x Long NVDA ETF | `0x7b0db77de2be91c91c7ee7622ffcd2b6e9bf57b1` | 978 |
| bStocks | BNB Chain | BBB | Blackberry | `0xcbb733b3dccbb983e49baac52abe7bc3a8e85a4f` | 861 |
| bStocks | BNB Chain | ASTSB | AST SpaceMobile | `0x58b6f5feeb8436489f5bf4a56619092b1fa8e777` | 748 |
| bStocks | BNB Chain | INTWB | GraniteShares 2X Long INTC ETF | `0x0735d9904b7e34e6fe39b0f66e00c111b3f2b681` | 721 |
| bStocks | BNB Chain | ORCLB | Oracle | `0x4684d9887fc1c71cba7bab8e88835cec217eb598` | 670 |
| bStocks | BNB Chain | AVGOB | Broadcom | `0x76682c454467b3a1150ad8b6a92fc5ee2c21d7ed` | 631 |
| bStocks | BNB Chain | WENB | Wendy's | `0xded1c5fb38c262beb9cff1e1116eff3c5bf278cd` | 549 |
| xStocks | BNB Chain | ANTx | Anthropic xStock | `0x909369940f22dc1c143ac78753a33f41597138b1` | 12.696 |
| xStocks | BNB Chain | BRK.Bx | Berkshire Hathaway xStock | `0x12992613fdd35abe95dec5a4964331b1ee23b50d` | 1.776 |
| xStocks | BNB Chain | MCDx | McDonald's xStock | `0x80a77a372c1e12accda84299492f404902e2da67` | 504 |
| xStocks | Ethereum | TSLAx | Tesla xStock | `0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0` | 1.600 |
| xStocks | Ethereum | MSTRx | MicroStrategy xStock | `0xae2f842ef90c0d5213259ab82639d5bbf649b08e` | 1.235 |
| xStocks | Ethereum | CRCLx | Circle xStock | `0xfebded1b0986a8ee107f5ab1a1c5a813491deceb` | 808 |
| xStocks | Ethereum | COINx | Coinbase xStock | `0x364f210f430ec2448fc68a49203040f6124096f0` | 586 |
| xStocks | Ethereum | AMZNx | Amazon.com xStock | `0x3557ba345b01efa20a1bddc61f573bfd87195081` | 565 |
| xStocks | X Layer | BMNRx | Bitmine xStock | `0xaeb681b69e5094e04d11bcef51a71358a374c3ed` | 1.149 |
| xStocks (verpackt) | BNB Chain | wBANKCx | Wrapped Bank Of China xStock | `0xdd5126d49b4c1e075c5b4249e289f1a00cc0a285` | 42.633 |
| xStocks (verpackt) | HyperEVM | wANTx | Wrapped Anthropic xStock | `0xabec6aeab037b77c09a2a99264f9c81a35b02649` | 714 |
| xStocks (verpackt) | HyperEVM | wSKHYx | Wrapped SK hynix xStock | `0x6215a58ed045d71f2561aaabe54f4c885c522998` | 541 |
| xStocks (verpackt) | Mantle | wUSPXx | Wrapped Franklin U.S. Equity Index xStock | `0xde5752c4f79c08193af97a6daa815c39cd069f89` | 1.057 |
| xStocks (verpackt) | X Layer | wRR.GBx | Wrapped Rolls-Royce xStock | `0x774892bf190784bf353ab4714fc09d2daa8bacc0` | 7.721 |
| xStocks (verpackt) | X Layer | wICEx | Wrapped Intercontinental Exchange xStock | `0xbdff6dd4cec5eeaff1e21d65863431e79755ea13` | 6.849 |
| xStocks (verpackt) | X Layer | wPDDx | Wrapped PDD xStock | `0xa26fe083984d2244267af5f2fe586b801ddba195` | 5.801 |
| xStocks (verpackt) | X Layer | wRMSx | Wrapped Hermes International xStock | `0x2a651d4b3265a0ca6677c6ae10060506d54a9fe1` | 5.655 |
| xStocks (verpackt) | X Layer | wNTESx | Wrapped NetEase xStock | `0x935ecc0a80a5739ae554a41cf0571b952494f576` | 4.791 |
| xStocks (verpackt) | X Layer | wMC.FRx | Wrapped LVMH Moet Hennessy Louis Vuitton xStock | `0x25c00d5d247c48418c1eeff30cc5c27a4dd45a00` | 4.205 |
| xStocks (verpackt) | X Layer | wBABAx | Wrapped Alibaba xStock | `0x74dbaec9d7e382f7f761ab4fad49ce1ebb2bad7b` | 3.457 |
| xStocks (verpackt) | X Layer | wJDx | Wrapped JD.com xStock | `0x680ec47a922710059a661b4427caf132aa7964f4` | 3.224 |
| xStocks (verpackt) | X Layer | wMRNAx | Wrapped Moderna xStock | `0xce0fbc16e820ab7fd6d2936f1533c2654ad49ae9` | 2.218 |

## OpenStocks und die Körbe von Flap

- **Flap** (BNB Chain) ist kein eigener Herausgeber: FQI `0xf9973eb58045da17066bc8fc4807602852547777` („Quantum computing-themed index curated by Flap.sh: Quantinuum, IBM, Alphabet and Anthropic bStocks“) und FMUSK `0xfe1049935c793a8ba171ea5f2e2c5562bed07777` („Elon Musk-themed index …: SpaceX and Tesla bStocks, Dogecoin and MarsCoin“) sind gewöhnliche Index-DTFs
  von **Reserve** (Version 5.0.0, 0,3 % beim Ausgeben), angelegt von Flaps Wallet. `totalAssets()` nennt die Teile. Je ein Pool gegen USDT auf PancakeSwap V3 (211 und 181 Tsd. $). Junger, kleiner Anbieter; seine Seite war am 31.10. umgeleitet worden (DNS-Angriff).
  **Entschieden, noch zu tun:** beide von Hand in den Fonds-Katalog, Herausgeber `reserve`, Anbieter „Flap“, Korb aus dem Vertrag, mit Hinweis auf den jungen Anbieter.
- **OpenStocks** (BNB Chain): Pre-IPO-Token oOPENAI und oANTHROPIC, je gegen USDT auf PancakeSwap V3; der Haupthandel läuft über PancakeSwap Infinity, das die App nicht kann. Eigentümer ist eine Wallet, für die 3 von 5 unterschreiben müssen (`0xd5c0d2fb74cb4b902f9bf08b8065f5ddce9d4dc1`): Sie darf Token ausgeben, anhalten, Wallets sperren und den Vertrag tauschen.
  Eingetragen in `RwaIssuer`, `RWA_ISSUERS` und `stockTicker`, mit Hinweis. Ältere Apps überspringen Herausgeber, die sie nicht kennen.

## 21Shares

21Shares (21.co) gibt auf keiner Chain Aktien- oder ETF-Token aus, nur verpackte Coins (21BTC, 21XRP, 21ADA, 21LTC, 21DOT, 21AVAX, 21BCH, 21BNB, 21SOL; in den Pools keiner mit nennenswertem Geld). Sein Bitcoin-ETF (bis 15.12.2026 ARKB, seitdem TBIT) ist als Token von **Dinari** in der App, mit Anbieter „21Shares“.
Die größten Herausgeber nach Marktwert Ende Dezember 2026: bStocks 1,21 Mrd. $, xStocks 1,09 Mrd., Ondo 875 Mio., Reality 281 Mio., dann Robinhood, Coinbase, Backpack und Dinari. Alle sind in der App.

## Braucht noch einen Beweis

**Entschieden am 31.12.2026: Metalle, Rohstoffe und Krypto-Körbe dieser Liste bleiben draußen.** Nur drei Metalle haben einen Pool im Verzeichnis: AYNI/USDT (98 Tsd. $; der Coin einer Goldmine in Peru, kein Gold), XAUt/XAUE (41 Tsd. $, kein Handel; „XAU Reward Token“, ein Topf über Tether Gold) und USDC/PASS (25 Tsd. $; „Passive Silver“, 5.000 Stück einer Wallet, niemand bürgt), dazu USDT/CXGT („CoinX Gold Token“, 1 Mrd. Stück, niemand bürgt).
Die übrigen Metalle und alle Körbe haben gar keinen, der etwas taugt. Bekommt einer später einen Pool mit Geld und Handel, steht der als „unbekannter Token“ in der Liste. MPS sind echte Anteile von Mt Pelerin (CoinGecko nennt den Vertrag), aber keine Aktie einer Börse: Er zählt als Coin.

- **Metalle und Rohstoffe:** AGL Apex Gold Ledger `0x63401cdd577478f9389a1683e866a937f072d1c2` (158 Tsd. $, 950 Mio. Stück), AYNI Gold `0x9d70bae2944ffa477f37bae227fd981e6eb31982`, XAUE `0xd5d6840ed95f58faf537865dca15d5f99195f87a`, PASG `0x083a96c390c942def68b6343d1c651eeae604b50`, PASS `0xfe75b71b348165f60b5be7f356b42da9b333b2b7` (alle Ethereum);
  PAXG Arbitrum `0xfeb4dfc8c4cf7ed305bb08065d08ec6ee6728429`; GOLD Base `0xf991c4de9e88a05a3c46f0faeda6540d17081de6`, XAUG Base `0x08c5dd8b64ec620aa31914bba13984b57e40c30b`; CXGT BNB Chain `0x9ea46e6cef7595e72e9bb30b4b3287c9fb85b889`; dazu GGBR und xU3O8.
- **Krypto-Körbe:** icETH `0x7c07f7abe10ce8e33dc6c5ad68fe033085256a84`, BED `0x4e3b170dcbe704b248df5f56d488114ace01b1c5`, DATA `0x33d63ba1e57e54779f7ddaeaa7109349344cf5f1`, BTC2X `0xd2ac55ca3bbd2dd1e9936ec640dcb4b745fde759`, JPG `0x02e7ac540409d32c90bfb51114003a9e1ff0249c`, GMI `0xaad4187a81689af72d91966c8119756e425cd7cf` (Ethereum),
  DPI Arbitrum `0x9737c658272e66faad39d7ad337789ee6d54f500`, MATIC2x-FLI-P Polygon `0xf287d97b6345bad3d88856b26fb7c0ab3f2c7976`. Zeuge: der Controller von Set Protocol (`isSet`) und der Deployer von Reserve.
- **Aktien:** MPS „MtPelerin Shares“ Ethereum `0x96c645d3d3706f793ef52c19bbace441900ed47d` (144 Tsd. $), EQMSFT HyperEVM `0xca911a8ae21baaf9cdec0baa45259c64ec8ae59e` (EQX), UNITREE `0x1f5c1a978d605830b45e1050173b923332d3cec9`, MAG7 `0x152f7613f362abf1c05db2ef2d6ef220302bf840`.
- **Unbekannter Anbieter auf Robinhood Chain:** ANTx1L `0x1937cad42b17d43bb2b347ce16d5288887c46c33` (105 Tsd. $), OPENAIx1L `0xfe09fb328be1c286b4f597ed34764b7472ae72c5`, NVDAx3L, GMEx3L, SPCXx3L, g3xHOOD. Eine Suche im Netz fand nichts. Bleiben „unbekannter Token“.
- **Solana, bei Jupiter geprüft und nicht in der App:** LINx, MAx, UBERx, AMBRx, SNDKx, MRVLx, ABTx, CMCSAx, JPMx, DAXx, BACx, GSx, GEVx, CSCOx, XIAOx, ACNx, MRKx (xStocks), PDDon und BABAon (Ondo), ONyc (1,65 Mio. $), CAKE und 3056.HK (Backpack), KAG, Republic preOPAI, tOpenAI, tKalshi und tSpaceX (Tessera), Shift (8, mit Hebel).
- **Bewusst nicht:** Securitize (nur zwischen Wallets mit Ausweis), Arcus (keine Pools), Openstock (keine Pools ab 500 $; eine andere Firma als OpenStocks).

## Nie zeigen (Nachahmer und Scherz-Token)

Robinhood Chain: MCD `0x08e91b65…`, GPRO `0xbc269b61…`, OPAI `0x69756f3f…`, ANTH „ANTHROPIC • Pre IPO Token“ `0x1e4482b8…` (alle genau 1.000.000 Stück, fremder Bauplan), EURC `0x37688059…`, USDG `0x9e781f1e…`, VND `0x31dd995e…`. Base: HKDAP, HKDA, RCHKD, EUR `0x832bcced…`, BRL, PLN, CAD$, MXNB `0x0eb6317e…`, EURC.z, alle Kopien auf `…07`,
alle „… Oil Fund“, „Gold Reserve“ und USFF. Ethereum: DCEUR, EURCV `0x1510a0ec…`, CNYT, CNH, RCHKD, GBP `0xb85bdbba…`, XAUt `0x86d9de11…`. BNB Chain: EURC `0x8a972ed3…`, CNYb, XAUT `0x75532019…` und `0x10b2b973…`, „ETF“ `0xec7bac72…` (1,47 Mio. $, nur ein Name). Solana: Digital und Global Oil Fund, USFF, SPDR.

## Viel Geld, aber niemand nennt sie (31.12.2026)

Token in Pools, die weder ein Herausgeber noch eine Liste kennt. Ohne Nachweis bleiben sie „unbekannter Token“:
- **Ethereum:** ETHM „Ethereum Mapped Token“ `0xf80fc1ce16cbcbd18421e9cd055ca1bb58a9e097` (7,87 Mio. $), USDM `0xbbaec992…` (3,6 Mio.) und BTCM `0x36f9975d…` (1,29 Mio.), alle drei am Beacon `0x52980e38866bc070c4b29107b82bbd40034d5191`; GBT `0x75aca4cd…` (2,6 Mio.), SIERRA `0xbceb5f6877d979ec621ae694da1102cb95691ad3` (103 Tsd.), NEST `0x07c57e32…`, BGB.
- **Andere Chains:** DeAI-T (BNB Chain); xOKSOL (631 Tsd. $) und syrupUSDC auf X Layer; ApeETH (551 Tsd. $) und syrupUSDC `0x41ca7586…` (619 Tsd. $) auf Arbitrum; SolvBTC `0xae4efbc7…` (482 Tsd. $) auf Ink; PRIME „Hastra PRIME“ `0x19ebb352…` (2,46 Mio. $) auf Avalanche; KII `0xeec6574e…` auf Mantle; QQQAI `0xa91d704b`, RWIV `0xcafeaa46`; PEAR auf HyperEVM.
- **Anteile an Tresoren von Ensemble** (HyperEVM): BEAR `0xe12f4758…`, SPACEANT `0xeb824306…`, VOL `0xeb22ec1b…`, iBULL `0xd2778440…`, BULL `0x2d561b24…`, iVOL `0x59a72a4b…`. **Volmex** (Arbitrum): ETHV, iETHV, iBTCV, klein.
- **Arc:** ARGUS `0xece5ca8bf9220718e5727754026757512212cb3c`, ARCMAN, ARCOON, TOLLY, WPAY, COOL, PEACH, DIVIDEND, UBI (Coins von Startplattformen).

**Weitere Belege, die sonst nirgends stehen:** Ondos Fabrik auf Robinhood Chain machte der Reihe nach 3 NVDAon, 4 SPCXon, 5 SPYon, 6 METAon, 8 AAPLon, 9 MSTRon, 10 CRCLon, 11 TSLAon, 12 QQQon, 13 FXION, 16 CPERon (15 Token insgesamt). BMNRon dort (`0x05d8e73787acd02c70a9c43dd6f0443e3b8d3d77`) ist über die Brücke der Chain gekommen, von Ondos Token auf Ethereum
(`0x33483A58079b4225b10e57958Ca28ad7b9CDbAF7`). ST0x: die inneren Token haben den Beacon `0xea084c8f…`, `asset()` = `0x38d52e0f`. EQX macht Token über den Aufruf `0x3b212a14`. Schon früher bewiesene xStocks: AAPLx `0x9d275685dc284c8eb1c79f6aba7a63dc75ec890a`, MSFTx `0x5621737f42dae558b81269fcb9e9e70c19aa6b35`, PLTRx `0x6d482cec5f9dd1f05ccee9fd3ff79b246170f8e2`.

**Nachahmer, die das alte Verzeichnis führte:** TRX `0x08942b84…` und `0x511aec8c…` (Ethereum), `0xfa1df3f6…` (Base), HYPE `0xaed86a53…` und BOT `0x59537849…` (BNB Chain), WBNB `0x7fdaa50d…` und HODL `0x4ba0d748…` (Base), MetaX `0xdc1b3f63…` (Arbitrum); auf Robinhood Chain MCD „Meridian Capital“ `0x378a50eac56f45fb74e4ce7f1962dbca33515c14`
(echt: `0x2fdaa4604f10f4ae7f66fa48a174bcd25b1ece20`) und MSFT „MemeSoft“ `0x82c6fe1082dcc6e71e9411cef2846a0a107c34ab` (echt: `0xe93237c50d904957cf27e7b1133b510c669c2e74`). ON auf BNB Chain `0x0e4f6209ed984b21edea43ace6e09559ed051d48` ist **kein** Nachahmer.

**Währungen ohne Nachweis** (bleiben draußen, bis einer gefunden ist): XZAR, PLNdt, DZAR, CLPC, ARSe, INRTX, KWDK, KESX, jCHF, weEUR, stEUR, CFR, soEUR, THBT; NZDS Ethereum `0xda446fad08277b4d2591536f204e018f32b6831c`, MXP Base `0xfb8d6faecacbe6c39906019ec468f2e084dbc526`, Dinar Solana `AgCpt2wgiLaV29fmaFTZMuM4Hn59gwCArkiMj24zHTVb`; bei Jupiter geprüft: IDRX, XSGD, TESOURO, BRZ (Solana); GBPA auf Arc.
Bleiben ganz draußen: EURT, CJPY, XCHF, alter JPYC, AUDF auf Avalanche.

**Solana, bei Jupiter geprüft, Adressen:** LINx `XsSr8anD1hkvNMu8XQiVcmiaTP7XGvYu7Q58LdmtE8Z`, MAx `XsApJFV9MAktqnAc6jqzsHVujxkGm9xcSUffaBoYLKC`, UBERx `XsAsZLF4MmsvS1sDxRMrUz7REjHfwbC9UAMXSRBqgEB`, AMBRx `XsaQTCgebC2KPbf27KUhdv5JFvHhQ4GDAPURwrEhAzb`, SNDKx `Xswbpc8UqU6e1j9QZEWCjBMjyvz4twqD7PCy6j2e7jj`, ABTx `XsHtf5RpxsQ7jeJ9ivNewouZKJHbPxhPoEy6yYvULr7`,
JPMx `XsMAqkcKsUewDrzVkait4e5u4y8REgtyS7jWgCpLV2C`, ONyc `5Y8NV33Vv7WbnLfq3zBcKSdYPrk7g2KoiQoe7M2tcxp5`, CAKE `CAKEcebDN4vqwAHBgj4ApzBvYCXsLWdsqCfFHNfW6Rui` und 3056.HK `FtUCRrJPCAXs3hJksduogAPbdjUH4PekdjyAHEjU6izr` (Backpack), KAG `8psBMSjPsyoNkgftQCDGAPtJtVto5Stzknk5W1rcdrVX`, Republic preOPAI `8jo8yuaQj2t48rKKUy5V7txxVihDo1Ayb2HvuBwSisS3`.
Nur bei Orca eingestuft: wECX/USDC (615 Tsd. $), GLDY/USDC (300 Tsd. $). GOLD `GoLDppdjB1vDTPSGxyMJFqdnj134yH6Prg9eqsGDiw6A` ist ein Token für Gold, SPDR `SPDRqi64yCd5seujmhHs6sdzCkkS5BqgJ4BN3arDDWA` nur ein Coin.

## Gelernte Token im fünften Probelauf (31.12.2026)

108 Token kennt das Verzeichnis zusätzlich zu den Listen der App, 19 davon neu: X Layer wMC.FRx, wRR.GBx, wICEx, wMRNAx, wBABAx, wNTESx, wJDx, wPDDx und BMNRx, Mantle wUSPXx, Ethereum MSTRx und TSLAx, BNB Chain BRK.Bx, aWDH, oANTHROPIC, oOPENAI und NOKB, Robinhood Chain GOOGLon und GMEon.
In die Listen der App kommen sie mit dem nächsten Lauf der Listen-Skripte (`notes/offene-punkte.md`, Teil 0, Punkt 5).

## Nächste Schritte

1. Unit-Tests für `scripts/neue-token.ts`: erledigt (`test/neue-token.test.ts`, `test/herausgeber.test.ts`, Gegenproben in `neue-token.json`), auch OpenStocks, Dinaris verpackte `.dw` und die Art „vor dem Börsengang“.
2. FQI und FMUSK in den Fonds-Katalog (siehe oben); die bewiesenen Token der Tabelle und die auf Solana in die festen Listen der App.
3. Metalle, Rohstoffe und Krypto-Körbe aus „Braucht noch einen Beweis“: weggelassen, Gründe dort.
4. Ondo, EQX und Dinari auf HyperEVM: GoPlus kennt die Chain nicht, dort bleibt CoinGecko der Zeuge.

## Werkzeuge in diesem Ordner

Nur zum Messen, sie ändern nichts. Aufruf aus dem Repo mit `NODE_USE_ENV_PROXY=1 npx tsx notes/herausgeber/<skript>`; `S` ist ein Ordner mit den Zählungen aus `scripts/pool-scan/` (`$S/ketten2/<chain>.json` von `zaehlen.ts`, `token-<chain>.json` von `token.ts`).
`baken.ts` (Baupläne aller unbekannten Token), `logik.ts` (Gruppen nach Logik-Vertrag), `tabelle.py` (Tabelle oben), `zeig.py` (Token zu einem Bauplan), `register.ts` (Bücher der Herausgeber), `nummern.ts` und `enkel.ts` (Fabrik an der Adresse nachrechnen), `unterschriften.ts` und `goplus-macher.ts` (wer hat ihn gemacht),
`wesen.ts` (Bauplan, Eigentümer und Code je Herausgeber), `rollen.ts` (wer darf ausgeben), `fragen.ts` (alle Funktionen eines Vertrags fragen), `werk.ts` und `geburt.ts` (Block und Transaktion der Entstehung), `emittenten-chains.ts` (dieselbe Adresse auf anderen Chains), `cg-gegen-pools.ts` (Gegenprobe mit CoinGecko).

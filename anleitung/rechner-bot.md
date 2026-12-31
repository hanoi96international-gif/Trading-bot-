# Bot auf einem Rechner (Kommandozeile)

[Zurück zur Übersicht](../README.md)


## Was du brauchst

- Einen Rechner, der **rund um die Uhr läuft**: einen kleinen Server (VPS, ab ca. 5 € im Monat),
  einen Raspberry Pi oder einen PC ohne Energiesparmodus. GitHub Actions eignet sich nicht,
  geplante Läufe starten dort oft Stunden zu spät.
- **Node.js 20.12 oder neuer** (am besten die aktuelle LTS-Version von [nodejs.org](https://nodejs.org)).
- Eine Position auf **aero.xyz** oder einem der anderen DEXe unter `DEX`. Alte Positionen von Aerodrome oder Velodrome
  laufen über die alten Verträge: Für sie steht unter `DEX` ab 2.3.3 `aerodrome`, `aerodrome-2`, `aerodrome-3` oder `velodrome`
  (welche, sagt der Vertrag des NFT, siehe [DEXe und Chains](dexe.md)). Rewards zahlen sie nicht mehr, nur Handelsgebühren.

## Einrichten in 6 Schritten

```bash
# 1. Repository herunterladen (oder als ZIP von GitHub) und in den Bot-Ordner wechseln
git clone https://github.com/hanoi96international-gif/Trading-bot-.git
cd Trading-bot-

# 2. Abhängigkeiten installieren
npm install

# 3. Einstellungen anlegen (Windows: copy .env.example .env)
cp .env.example .env
chmod 600 .env        # nur du darfst die Datei lesen (Linux/macOS)
```

4. `.env` mit einem Texteditor öffnen und mindestens `RPC_URL`, `PRIVATE_KEY` und am besten
   `POSITION_ID` eintragen. Die Positionsnummer siehst du auf aero.xyz bei deiner Position (z. B. `#12345`).
   `TESTMODUS=ja` erst einmal so lassen.
5. Einmal prüfen, ob alles stimmt:

   ```bash
   npm run status
   ```

   Der Bot zeigt Position, Preis und Bereich. Ist die Position gerade aus dem Bereich, listet er auf,
   was er tun würde. Er sendet dabei nichts.
6. Bot im Testmodus ein paar Stunden oder Tage beobachten lassen (`npm start`). Wenn seine Pläne
   vernünftig aussehen: in der `.env` `TESTMODUS=nein` setzen und neu starten. Ab jetzt handelt er selbst.

**Tipp:** Fang mit einem kleinen Betrag an und schau dir die ersten echten Rebalances genau an
(jede Transaktion steht mit Link zum Block-Explorer im Log).

## Dauerhaft laufen lassen

Auf einem Linux-Server geht das am einfachsten mit **pm2**, das den Bot nach Abstürzen und Neustarts
des Servers automatisch wieder startet:

```bash
npm install -g pm2
pm2 start npm --name aero-bot -- start
pm2 save
pm2 startup          # zeigt einen Befehl an, den du einmal ausführst
pm2 logs aero-bot    # Log ansehen
```

Ist die RPC beim Start noch nicht erreichbar (etwa direkt nach einem Neustart des Servers), versucht der
Bot es im Prüfintervall weiter, statt sich zu beenden. Nur bei einer falschen Einstellung hört er auf (mit
Exit-Code 1).

Auf einem Windows-PC: Fenster mit `npm start` offen lassen und den Energiesparmodus abschalten.

Es darf **immer nur ein Bot pro Position** laufen, auch nicht Rechner und App gleichzeitig. Auf demselben
Rechner verhindert der Bot einen zweiten Start selbst.

Beenden mit **Strg+C**: Der Bot schließt den laufenden Schritt sauber ab. Mitten im Rebalance
unterbrochen? Einfach wieder starten, er macht weiter. Lösche `zustand.json` nicht, solange ein
Rebalance offen ist.

## Alle Einstellungen

| Einstellung | Standard | Bedeutung |
|---|---|---|
| `RPC_URL` | – | Zugang zur Chain, z. B. `https://mainnet.base.org` |
| `PRIVATE_KEY` | – | Privater Schlüssel des Bot-Kontos |
| `TESTMODUS` | `ja` | `ja` = nur beobachten und Pläne zeigen, `nein` = wirklich handeln |
| `POSITION_ID` | leer | Nummer der Position; leer = automatisch suchen |
| `POOL_ADRESSE` | leer | grenzt die automatische Suche auf einen Pool ein (findet dann auch gestakte Positionen) |
| `RANGE_BREITE_PROZENT` | leer | Range beim Rebalance: ±x % um den Preis; leer = dieselbe ±-Spanne wie beim Start; `auto` = die Breite mit der besten Netto-APR (Kurse von Hyperliquid) |
| `AUTO_COMPOUND_STUNDEN` | `24` | spätestens so oft Erträge wieder einzahlen (`0` = aus); `auto` (ab 1.57.0): sobald die Erträge den besten Punkt für das Gas erreichen (√(2 × Gas × Wert), frühestens alle 4 h) |
| `WARTEZEIT_SEKUNDEN` | `30` (bis 1.53.0 `60`) | so lange muss die Position ohne Unterbrechung aus dem Bereich sein, bevor der Bot handelt (das alte `WARTEZEIT_MINUTEN` gilt weiter) |
| `SLIPPAGE_PROZENT` | `0,5` | erlaubte Preisabweichung beim Tauschen und Ein-/Auszahlen |
| `PRUEF_INTERVALL_SEKUNDEN` | `30` | wie oft der Preis geprüft wird |
| `MAX_REBALANCES_PRO_TAG` | `6` | höchstens so viele Rebalances in 24 Stunden (`0` = kein Limit) |
| `MAX_GASPREIS_GWEI` | je Chain wie in der App | bei höherer Base-Fee wartet der Bot (`0` = egal). Ohne Eintrag ab 1.11.0 die Grenze der App für die Chain: 1 gwei auf Base und den anderen Aero-Chains, 5 auf Ethereum, 3 auf BNB Chain, 25 auf Avalanche, 500 auf Polygon (vorher überall 1) |
| `STAKEN` | `auto` | `auto` = wie die alte Position, `ja` = immer staken, `nein` = nie (bei Uniswap ohne Wirkung; bei PancakeSwap auf BNB Chain ab 1.31.0: in die CAKE-Farm) |
| `DEX` | `aero` | `aero`, `uniswap-v3`, `uniswap-v4`, `pancake-v3`, `sushi-v3`, `quickswap-v3`, `camelot-v3`, `pharaoh-v3`, `blackhole-clmm`, `thena-integral`, `fables`, `nest-cl`, `kittenswap`, `hybra`, `supernova-cl`, `alandale`, `up`, `ramses-v3`, `project-x`, `hyperswap-v3`, `fluxion`, `community-v3`, `agni`, `aerodrome`, `aerodrome-2`, `aerodrome-3` oder `velodrome`; dann nimmt der Bot die Verträge der Chain aus `src/dexes.ts` (Uniswap V3 und V4: Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, Avalanche, Robinhood Chain, Unichain, Ink, X Layer, HyperEVM, Arc; PancakeSwap: Base, Ethereum, Arbitrum, BNB Chain, dort mit der CAKE-Farm des MasterChefs, und Robinhood Chain; SushiSwap: Base, Ethereum, Arbitrum, OP Mainnet, BNB Chain, Polygon, Robinhood Chain; CommunityV3 und Supernova: Ethereum; QuickSwap: Polygon; Camelot: Arbitrum; Pharaoh: Avalanche; Blackhole: Avalanche; Thena: BNB Chain; up., Fables und Alandale: Robinhood Chain; Ramses: Robinhood Chain und HyperEVM; Fluxion und Agni: Mantle; Aerodrome (alt): Base; Velodrome (alt): OP Mainnet, Ink, Unichain; Nest, KittenSwap, Hybra, Project X und HyperSwap: HyperEVM). Bei `uniswap-v4` braucht der Bot `POSITION_ID` (V4-Positionen lassen sich nicht über die Wallet finden), bei `fables` die Nummer der Range (dezimal oder `0x…`) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | leer | Telegram-Nachrichten |
| `ZUSTAND_DATEI` | `zustand.json` | hier merkt sich der Bot, woran er gerade arbeitet |
| `SWAP_PRIORITY_FEE_GWEI` | `0` | Priority-Fee für Swaps; `0` bedeutet 1 wei (siehe unten) |
| `AERO_TOKEN_ADRESSE` | je Chain | Token, in dem die Gauges auszahlen; nur in Sonderfällen nötig |

## Nachrichten per Telegram (optional)

1. In Telegram `@BotFather` anschreiben, `/newbot` senden, Namen vergeben. Du bekommst einen **Token**.
2. Deinem neuen Bot irgendeine Nachricht schicken.
3. Im Browser `https://api.telegram.org/bot<TOKEN>/getUpdates` öffnen (`<TOKEN>` ersetzen).
   Dort steht `"chat":{"id":123456789,...`. Das ist deine **Chat-ID**.
4. App: Optionen (Zahnrad auf der Übersicht) → „Bot und Telegram“ → Token und Chat-ID eintragen → „Speichern und
   Telegram testen“.
   Rechner: beides in die `.env` eintragen (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) und neu starten.

Du bekommst dann Meldungen, wenn die Position aus dem Bereich läuft, wenn ein Rebalance oder Compound
startet und fertig ist, und wenn etwas schiefgeht.

Ab 2.3.3 wartet auch der Bot auf dem Rechner, wenn andere Pools einen anderen Preis nennen als der Pool der Position (siehe
„Weggesprungener Preis“ in [Was der Bot genau macht](ablauf.md)). Den Preis trotzdem nehmen, „Neu aufstellen“, geht nur in der App.

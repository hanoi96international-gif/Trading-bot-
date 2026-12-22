# Kaminos Vaults auf Solana (geprüft am 22.12.2026, nur gelesen)

- **Jupiter handelt die Anteile nicht** (keine Suche findet sie). Einzahlen geht nur über Kaminos Programm
  `KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd` (kvault 2.2.2, IDL im npm-Paket `@kamino-finance/klend-sdk` 14.1.1),
  Kredite in `KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD`.
- **Adressen der Vaults** nennt DefiLlama: `yields.llama.fi/poolsEnriched?pool=<id>` → `pool_old` (Projekt
  `kamino-lend`, `url` mit `/earn/lend/`). `api.kamino.finance` ist nicht nötig (und in der Umgebung nicht frei).
- **Einzahlen:** `deposit_with_min_shares_out(max_amount, min_shares_out)` (Diskriminator 74,127,128,80,4,221,193,91), 13
  Konten, danach alle Reserven des Vaults (beschreibbar) und ihre Lending-Markets (nur lesen). **Abheben:**
  `withdraw_from_available` (aus dem freien Geld) oder `withdraw` je Reserve (183,18,70,156,148,109,161,34).
- **Aufbau** (Konto 62.552 Bytes): token_mint @80, Dezimalstellen @112, token_vault @120, Token-Programm @152, shares_mint
  @184, frei @224, Anteile @232, Gebühren in bps @256/@264, 25 Zuteilungen ab @312 je 2.160 Bytes (Reserve @+0, ctoken_vault
  @+32, Gewicht @+64, ctoken_allocation @+1104), Mindestbeträge @58408/@58416, Name @58528 (40), Lookup-Table @58568,
  Farm @58600, Abzug beim Abheben @58680 (Lamports)/@58688 (bps), Einzahlgrenze @58736, permissioning_authority @58840.
- **Reserve** (8.624 Bytes): Markt @32, Vorrat @160, frei @224, verliehen @232 (u128 / 2^60), Gebühren @344/@360/@376,
  ctoken-Mint @2560, ctoken-Menge @2592, Warteschlange @6968.

| Vault | Zins ohne Rewards | Größe | sofort abziehbar |
|---|---|---|---|
| Kamino Institutional Commodity Yield (USDC) | 8,0 % | 28,1 Mio. $ | **0 %**, Warteschlange: scheidet aus |
| Allez USDC | 5,9 % | 8,3 Mio. $ | 64 % |
| Steakhouse High Yield USDG | 5,5 % (+2,3 % Farm) | 26,8 Mio. $ | 12 % |
| Steakhouse USDC | 4,5 % | 12,3 Mio. $ | 36 % |
| Plume x Re7 USDC | 4,5 % (+3,5 % Farm) | 13,0 Mio. $ | 21 % |
| Sentora PYUSD | 3,5 % (+4,2 % Farm) | 103 Mio. $ | 14 % |

Zum Vergleich Jupiter Lend: USDC 4,3 %, USDG 6,4 %, jederzeit abziehbar. Der Vorsprung bei USDC ist also etwa 1,6 Punkte
(16 $ im Jahr je 1.000 $), bei USDG keiner; die Farm-Rewards bekäme man nur mit dem Staken der Anteile in Kaminos Farm.
Skript: `NODE_USE_ENV_PROXY=1 node notes/kamino/read.mjs <Vault-Adresse> …`.

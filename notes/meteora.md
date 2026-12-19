# Meteora DLMM (Solana): Vorarbeit für den Einbau

Stand 19.12.2026, nur gelesen; noch kein Code.

## Quellen

- **dlmm-api.meteora.ag antwortet nicht mehr** (jede Adresse 404, auch `/pair/all_with_pagination`, `/pair/all`).
  Meteora hat eine neue API; deren Host ist in der Umgebung nicht freigegeben (erst finden, dann freigeben lassen).
- **IDL** (Anchor, Version 0.13.1): `https://raw.githubusercontent.com/MeteoraAg/dlmm-sdk/main/idls/dlmm.json`
  (217 KB, 75 Instruktionen, Diskriminatoren stehen darin). Programm `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`.
- **DefiLlama** (`yields.llama.fi`, Projekt `meteora-dlmm`): 555 Pools am 19.12.2026, `poolMeta` wie
  „0.1% - binStep 10“, `underlyingTokens` = die beiden Mints; die Adresse des Paars steht nicht darin (`pool` ist eine
  UUID). Größte: YZY/USDC 37 Mio. $, ANTFUN/USDT, MELANIA/USDC, JUPUSD/USDC, TRUMP/USDC, MU/USDC (xStock? prüfen).

## Aufbau (aus der IDL, an der Chain noch zu prüfen)

- **LbPair** (bytemuck, Diskriminator `[33,11,49,98,181,101,177,13]`): `active_id` i32, `bin_step` u16, `status`,
  `token_x_mint`, `token_y_mint`, `reserve_x`, `reserve_y`, `reward_infos[2]`, `oracle`, `bin_array_bitmap[16]`
  (u64), `token_mint_x_program_flag`/`…_y_…`. Preis eines Bins: (1 + bin_step/10000)^bin_id (Y je X, roh).
- **PositionV2** (`[117,176,212,199,245,180,133,182]`): `lb_pair`, `owner`, `liquidity_shares[70]` (u128),
  `reward_infos[70]`, `fee_infos[70]`, `lower_bin_id`, `upper_bin_id`, `operator`, `lock_release_point`,
  `fee_owner`. Höchstens 70 Bins je Position (`increase_position_length` erweitert).
- **BinArray** (`[92,142,92,220,5,148,70,181]`): `index` i64 (= floor(bin_id / 70)), `lb_pair`, `bins[70]`; Bin:
  `amount_x`, `amount_y`, `price`, `liquidity_supply`, … **Achtung:** Die IDL 0.13.1 hat im Bin Felder für Limit-Orders
  (gleiche Größe 144 Byte wie das alte Layout mit `reward_per_token_stored`); vor dem Lesen an einem echten Konto
  prüfen, welches Layout (Feld `version` der BinArray) gilt.
- Bin-Arrays gehen als **remaining accounts** in die Instruktionen (nicht in der Kontoliste der IDL).
- **Instruktionen für einen Rebalance:** `remove_liquidity_by_range2(from_bin_id, to_bin_id, bps_to_remove,
  remaining_accounts_info)`, `claim_fee2(min_bin_id, max_bin_id, …)`, `claim_reward2(reward_index, …)`,
  `close_position2`, `swap2(amount_in, min_amount_out, …)`, `initialize_position(lower_bin_id, width)` (neues
  Konto mit Schlüsselpaar, Miete), `initialize_bin_array(index)` (fehlende Arrays, Miete),
  `add_liquidity_by_strategy2(LiquidityParameterByStrategy{amount_x, amount_y, active_id, max_active_bin_slippage,
  strategy_parameters{min_bin_id, max_bin_id, strategy_type, parameteres[64]}}, remaining_accounts_info)`.
  Es gibt auch `rebalance_liquidity` (ungeprüft). `RemainingAccountsInfo` = Liste von (Art, Länge) für
  Transfer-Hooks von Token-2022.

## Plan

1. Layout an echten Konten prüfen (ein LbPair, eine PositionV2, ein BinArray über solana-rpc.publicnode.com).
2. Adresse eines Paars finden (PDA-Seeds aus dem Quelltext des Programms bzw. des SDK).
3. Wie Orca/Raydium (`src/solana/whirlpool.ts`, `raydium-clmm.ts`, `clmm-plan.ts`): Lesen, Werte, Rebalance,
   Compound; LiteSVM-Test mit dem echten Programm (`e2e/solana-artefakte.ts`).

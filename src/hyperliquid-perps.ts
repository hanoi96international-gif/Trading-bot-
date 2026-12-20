// Hyperliquid's perpetuals (HyperCore): the market (metaAndAssetCtxs), the perps account with its positions
// (clearinghouseState) and open orders (frontendOpenOrders), and the L1 actions the portfolio trader sends with
// leverage: orders (IOC and stop at the exchange), the leverage of a coin, cancels. The wire format follows
// hyperliquid-python-sdk (utils/signing.py: order_request_to_order_wire, order_type_to_wire; exchange.py:
// update_leverage, bulk_cancel); signed with signL1Action of src/hypercore.ts like the spot orders.

import { floorTo, wireNumber } from './hypercore.ts';

/** A perpetual of Hyperliquid's main list: its asset number is its place in the list. */
export interface PerpAsset {
  name: string;
  index: number;
  szDecimals: number;
  maxLeverage: number;
  /** Only isolated margin (new listings): the bot leaves such coins out (it trades on cross margin). */
  onlyIsolated: boolean;
  delisted: boolean;
  markPx: number;
  midPx?: number;
  /** Funding per hour (0.0000125 = Hyperliquid's base rate; positive: longs pay). */
  funding: number;
}

/** The perpetuals of a metaAndAssetCtxs answer ([{ universe }, [contexts]]), by name. */
export function parsePerpMarket(body: unknown): Map<string, PerpAsset> {
  if (!Array.isArray(body) || body.length < 2) throw new Error('Hyperliquid: unerwartete Antwort (keine Perps)');
  const universe = (body[0] as { universe?: unknown } | null)?.universe;
  const contexts = body[1];
  if (!Array.isArray(universe) || !Array.isArray(contexts)) throw new Error('Hyperliquid: unerwartete Antwort (keine Perps)');
  const out = new Map<string, PerpAsset>();
  universe.forEach((entry, index) => {
    const asset = entry as Record<string, unknown> | null;
    const ctx = contexts[index] as Record<string, unknown> | undefined;
    const name = asset?.name;
    const szDecimals = Number(asset?.szDecimals);
    const maxLeverage = Number(asset?.maxLeverage);
    const markPx = Number(ctx?.markPx);
    if (typeof name !== 'string' || !Number.isInteger(szDecimals) || szDecimals < 0 || szDecimals > 8 || !(maxLeverage >= 1) || !(markPx > 0)) return;
    const midPx = Number(ctx?.midPx);
    const funding = Number(ctx?.funding);
    out.set(name, {
      name,
      index,
      szDecimals,
      maxLeverage,
      onlyIsolated: asset?.onlyIsolated === true,
      delisted: asset?.isDelisted === true,
      markPx,
      midPx: midPx > 0 ? midPx : undefined,
      funding: Number.isFinite(funding) ? funding : 0,
    });
  });
  return out;
}

/** A price of a perpetual as Hyperliquid takes it: 5 significant figures (whole numbers always), at most 6 − size decimals. */
export function perpPrice(value: number, szDecimals: number): string {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error('Kein Preis');
  const decimals = Math.max(0, 6 - szDecimals);
  const figures = value >= 1e5 ? Math.round(value) : Number(value.toPrecision(5));
  const rounded = Number(figures.toFixed(decimals));
  if (!(rounded > 0)) throw new Error('Preis zu klein für Hyperliquid');
  return wireNumber(rounded, decimals);
}

/** A size in the coin's steps (rounded down: the bot never asks for more than it means). */
export function perpSize(value: number, szDecimals: number): string {
  return wireNumber(floorTo(Math.abs(value), szDecimals), szDecimals);
}

export type PerpOrderType = { limit: { tif: 'Ioc' | 'Gtc' | 'Alo' } } | { trigger: { isMarket: boolean; triggerPx: string; tpsl: 'tp' | 'sl' } };

/** One order as Hyperliquid reads it (the keys in this order: the signature hashes them). */
export interface PerpOrderWire {
  a: number;
  b: boolean;
  p: string;
  s: string;
  r: boolean;
  t: PerpOrderType;
}

export function perpOrderWire(asset: number, isBuy: boolean, price: string, size: string, reduceOnly: boolean, type: PerpOrderType): PerpOrderWire {
  // the trigger's keys in the SDK's order (isMarket, triggerPx, tpsl)
  const t: PerpOrderType = 'trigger' in type ? { trigger: { isMarket: type.trigger.isMarket, triggerPx: type.trigger.triggerPx, tpsl: type.trigger.tpsl } } : { limit: { tif: type.limit.tif } };
  return { a: asset, b: isBuy, p: price, s: size, r: reduceOnly, t };
}

export function perpOrderAction(orders: PerpOrderWire[], grouping: 'na' | 'normalTpsl' | 'positionTpsl' = 'na') {
  return { type: 'order', orders, grouping };
}

/** The coin's leverage on cross margin (whole numbers: Hyperliquid takes no other). */
export function updateLeverageAction(asset: number, leverage: number, isCross = true) {
  return { type: 'updateLeverage', asset, isCross, leverage: Math.max(1, Math.round(leverage)) };
}

export function cancelAction(cancels: { asset: number; oid: number }[]) {
  return { type: 'cancel', cancels: cancels.map((entry) => ({ a: entry.asset, o: entry.oid })) };
}

/**
 * A buy or sell at once (IOC), at most `slippage` from the mark price: a market order as Hyperliquid's app sends it.
 * Size in coins, signed (positive: buy).
 */
export function marketOrder(asset: PerpAsset, size: number, slippage: number, reduceOnly = false): PerpOrderWire {
  const isBuy = size > 0;
  const reference = asset.midPx ?? asset.markPx;
  const price = perpPrice(reference * (isBuy ? 1 + slippage : 1 - slippage), asset.szDecimals);
  return perpOrderWire(asset.index, isBuy, price, perpSize(size, asset.szDecimals), reduceOnly, { limit: { tif: 'Ioc' } });
}

/**
 * The stop at the exchange of a position (size signed as the position): a reduce-only market order once the mark price
 * crosses `triggerPx`. It works while the app sleeps; its limit lies 10 % beyond the trigger (Hyperliquid's
 * market orders need one).
 */
export function stopOrder(asset: PerpAsset, positionSize: number, triggerPx: number): PerpOrderWire {
  const isBuy = positionSize < 0;
  const trigger = perpPrice(triggerPx, asset.szDecimals);
  const limit = perpPrice(Number(trigger) * (isBuy ? 1.1 : 0.9), asset.szDecimals);
  return perpOrderWire(asset.index, isBuy, limit, perpSize(positionSize, asset.szDecimals), true, { trigger: { isMarket: true, triggerPx: trigger, tpsl: 'sl' } });
}

/** Price of the stop of a position: `distance` below the mark for a long, above it for a short. */
export function stopTrigger(markPx: number, positionSize: number, distance: number): number {
  return positionSize > 0 ? markPx * (1 - distance) : markPx * (1 + distance);
}

// ------------------------------------------------------------------ the account

export interface PerpPosition {
  coin: string;
  /** Coins, signed (negative: short). */
  size: number;
  entryPx: number;
  /** Value of the position at the mark price (dollars, always positive). */
  valueUsd: number;
  unrealizedPnl: number;
  liquidationPx?: number;
  marginUsed: number;
  leverage: number;
  cross: boolean;
  /** Funding paid since the position was opened (dollars; negative: received). */
  fundingSinceOpen: number;
}

export interface PerpState {
  /** Value of the perps account (USDC with the positions' profit or loss). */
  accountValue: number;
  withdrawable: number;
  marginUsed: number;
  /** Margin the exchange keeps for the positions on cross margin: below it they are liquidated. */
  maintenanceUsed: number;
  positions: PerpPosition[];
}

/** The perps account with its positions (answer of clearinghouseState; null: an account Hyperliquid does not know). */
export function parsePerpState(body: unknown): PerpState {
  if (body === null) return { accountValue: 0, withdrawable: 0, marginUsed: 0, maintenanceUsed: 0, positions: [] };
  const state = body as { marginSummary?: Record<string, unknown>; withdrawable?: unknown; crossMaintenanceMarginUsed?: unknown; assetPositions?: unknown };
  if (!state || typeof state !== 'object' || !state.marginSummary) throw new Error('Hyperliquid: unerwartete Antwort (clearinghouseState)');
  const num = (value: unknown) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  };
  const positions: PerpPosition[] = [];
  for (const entry of Array.isArray(state.assetPositions) ? state.assetPositions : []) {
    const position = (entry as { position?: Record<string, unknown> } | null)?.position;
    if (!position || typeof position.coin !== 'string') continue;
    const size = num(position.szi);
    if (!size) continue;
    const leverage = position.leverage as { type?: unknown; value?: unknown } | undefined;
    const liquidationPx = num(position.liquidationPx);
    positions.push({
      coin: position.coin,
      size,
      entryPx: num(position.entryPx),
      valueUsd: Math.abs(num(position.positionValue)),
      unrealizedPnl: num(position.unrealizedPnl),
      liquidationPx: liquidationPx > 0 ? liquidationPx : undefined,
      marginUsed: num(position.marginUsed),
      leverage: num(leverage?.value) || 1,
      cross: leverage?.type !== 'isolated',
      fundingSinceOpen: num((position.cumFunding as { sinceOpen?: unknown } | undefined)?.sinceOpen),
    });
  }
  return {
    accountValue: Math.max(0, num(state.marginSummary.accountValue)),
    withdrawable: Math.max(0, num(state.withdrawable)),
    marginUsed: Math.max(0, num(state.marginSummary.totalMarginUsed)),
    maintenanceUsed: Math.max(0, num(state.crossMaintenanceMarginUsed)),
    positions,
  };
}

export interface PerpOpenOrder {
  coin: string;
  oid: number;
  isBuy: boolean;
  size: number;
  isTrigger: boolean;
  triggerPx?: number;
  reduceOnly: boolean;
  /** "Stop Market", "Limit" … */
  orderType: string;
  /** A stop for the whole position (Hyperliquid's own TP/SL of a position, size 0). */
  positionTpsl: boolean;
}

/** Open orders of the account (answer of frontendOpenOrders). */
export function parseOpenOrders(body: unknown): PerpOpenOrder[] {
  if (body === null) return [];
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (frontendOpenOrders)');
  const out: PerpOpenOrder[] = [];
  for (const entry of body as Record<string, unknown>[]) {
    const oid = Number(entry?.oid);
    if (typeof entry?.coin !== 'string' || !Number.isSafeInteger(oid)) continue;
    const triggerPx = Number(entry.triggerPx);
    out.push({
      coin: entry.coin,
      oid,
      isBuy: entry.side === 'B',
      size: Number(entry.sz) || 0,
      isTrigger: entry.isTrigger === true,
      triggerPx: triggerPx > 0 ? triggerPx : undefined,
      reduceOnly: entry.reduceOnly === true,
      orderType: typeof entry.orderType === 'string' ? entry.orderType : '',
      positionTpsl: entry.isPositionTpsl === true,
    });
  }
  return out;
}

/** One fill of the account (Hyperliquid's userFillsByTime): price, size, side and what it closed. */
export interface PerpFill {
  coin: string;
  px: number;
  sz: number;
  isBuy: boolean;
  time: number;
  /** Profit of the part it closed, without the fee (Hyperliquid's closedPnl). */
  closedPnl: number;
  /** Fee paid (USDC). */
  fee: number;
  oid: number;
}

/** The account's fills since `startTime` (several parts of one order at one time as one fill). */
export function userFillsRequest(user: string, startTime: number): Record<string, unknown> {
  return { type: 'userFillsByTime', user, startTime: Math.max(0, Math.floor(startTime)), aggregateByTime: true };
}

/** Fills of the account (answer of userFillsByTime). */
export function parseFills(body: unknown): PerpFill[] {
  if (body === null) return [];
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (userFillsByTime)');
  const out: PerpFill[] = [];
  for (const entry of body as Record<string, unknown>[]) {
    const px = Number(entry?.px);
    const sz = Number(entry?.sz);
    const time = Number(entry?.time);
    if (typeof entry?.coin !== 'string' || !(px > 0) || !(sz > 0) || !Number.isFinite(time)) continue;
    out.push({ coin: entry.coin, px, sz, isBuy: entry.side === 'B', time, closedPnl: Number(entry.closedPnl) || 0, fee: Number(entry.fee) || 0, oid: Number(entry.oid) || 0 });
  }
  return out;
}

/**
 * What the fills of a coin since `since` (or of the order `oid`, a stop) closed of a position of `size` coins (signed):
 * the closing side only (sells of a long, buys of a short), at most the position. Its average price and its profit after fees as the exchange
 * counts it; undefined without such fills.
 */
export function closedByFills(fills: readonly PerpFill[], coin: string, size: number, since: number, oid?: number): { size: number; px: number; profit: number } | undefined {
  let left = Math.abs(size);
  let closed = 0;
  let value = 0;
  let profit = 0;
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    if (fill.coin !== coin || fill.isBuy !== size < 0 || left <= 1e-12) continue;
    // the stop's own fills (by its order), else what filled after `since`
    if (oid !== undefined ? fill.oid !== oid : fill.time < since) continue;
    const part = Math.min(fill.sz, left);
    const share = part / fill.sz;
    closed += part;
    value += part * fill.px;
    profit += (fill.closedPnl - fill.fee) * share;
    left -= part;
  }
  return closed > 0 ? { size: closed, px: value / closed, profit } : undefined;
}

/** What happened to each order of an order action: filled, resting (a stop waits), or the reason it was refused. */
export function parseOrderStatuses(data: unknown): { filled?: { size: number; avgPx: number; oid?: number }; resting?: { oid?: number }; error?: string }[] {
  const statuses = (data as { statuses?: unknown[] } | undefined)?.statuses;
  if (!Array.isArray(statuses)) return [{ error: 'keine Antwort zur Order' }];
  return statuses.map((status) => {
    if (typeof status === 'string') return status === 'success' ? {} : { error: status };
    const entry = status as Record<string, unknown>;
    if (typeof entry?.error === 'string') return { error: entry.error };
    const filled = entry?.filled as { totalSz?: string; avgPx?: string; oid?: number } | undefined;
    if (filled) return { filled: { size: Number(filled.totalSz), avgPx: Number(filled.avgPx), oid: filled.oid } };
    const resting = entry?.resting as { oid?: number } | undefined;
    if (resting) return { resting: { oid: resting.oid } };
    return { error: JSON.stringify(status).slice(0, 200) };
  });
}

export function perpInfoBody(type: 'clearinghouseState' | 'frontendOpenOrders', user: string): Record<string, unknown> {
  return { type, user };
}

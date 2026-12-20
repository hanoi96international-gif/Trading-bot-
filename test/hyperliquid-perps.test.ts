import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Wallet } from 'ethers';
import { signL1Action } from '../src/hypercore.ts';
import {
  closedByFills,
  parseFills,
  userFillsRequest,
  cancelAction,
  marketOrder,
  parseOpenOrders,
  parseOrderStatuses,
  parsePerpMarket,
  parsePerpState,
  perpOrderAction,
  perpOrderWire,
  perpPrice,
  perpSize,
  stopOrder,
  stopTrigger,
  updateLeverageAction,
} from '../src/hyperliquid-perps.ts';
import { perpsStopDistance, safeStopPx, stopBeyondLiquidation, stopIsStale } from '../src/trading/portfolio-perps.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/hl-perps.json', import.meta.url), 'utf8'));
const sdkKey = new Wallet('0x0123456789012345678901234567890123456789012345678901234567890123');

test('perp orders sign as hyperliquid-python-sdk does (tests/signing_test.py)', async () => {
  // test_l1_action_signing_order_matches: ETH (asset 1), buy 100 at 100, GTC, nonce 0
  const limit = perpOrderAction([perpOrderWire(1, true, perpPrice(100, 4), perpSize(100, 4), false, { limit: { tif: 'Gtc' } })]);
  const main = await signL1Action(sdkKey, limit, 0, true);
  assert.equal(main.r, '0xd65369825a9df5d80099e513cce430311d7d26ddf477f5b3a33d2806b100d78e');
  assert.equal(main.s, '0x2b54116ff64054968aa237c20ca9ff68000f977c93289157748a3162b6ea940e');
  assert.equal(main.v, 28);
  // test_l1_action_signing_tpsl_order_matches: a stop (trigger 103, market, sl)
  const stop = perpOrderAction([perpOrderWire(1, true, '100', '100', false, { trigger: { isMarket: true, triggerPx: '103', tpsl: 'sl' } })]);
  const signed = await signL1Action(sdkKey, stop, 0, true);
  assert.equal(signed.r, '0x98343f2b5ae8e26bb2587daad3863bc70d8792b09af1841b6fdd530a2065a3f9');
  assert.equal(signed.s, '0x6b5bb6bb0633b710aa22b721dd9dee6d083646a5f8e581a20b545be6c1feb405');
  assert.equal(signed.v, 27);
  const testnet = await signL1Action(sdkKey, stop, 0, false);
  assert.equal(testnet.r, '0x971c554d917c44e0e1b6cc45d8f9404f32172a9d3b3566262347d0302896a2e4');
});

test('the perps market, prices and sizes as Hyperliquid takes them', () => {
  const market = parsePerpMarket(fixture.metaAndAssetCtxs);
  const btc = market.get('BTC')!;
  assert.equal(btc.index, 0);
  assert.equal(btc.szDecimals, 5);
  assert.equal(btc.maxLeverage, 40);
  assert.ok(btc.markPx > 1000);
  assert.equal(market.get('ETH')!.index, 1);
  assert.equal(market.get('HYPE')!.maxLeverage, 10);
  // 5 significant figures, at most 6 − szDecimals decimals
  assert.equal(perpPrice(47172.56, 5), '47173');
  assert.equal(perpPrice(123456.7, 5), '123457');
  assert.equal(perpPrice(3.456789, 2), '3.4568');
  assert.equal(perpPrice(0.0123456, 0), '0.012346');
  assert.equal(perpSize(0.123456789, 5), '0.12345');
  assert.equal(perpSize(-2.5, 0), '2');
  const buy = marketOrder(btc, 0.01, 0.01);
  assert.equal(buy.b, true);
  assert.equal(buy.r, false);
  assert.deepEqual(buy.t, { limit: { tif: 'Ioc' } });
  assert.ok(Number(buy.p) > (btc.midPx ?? btc.markPx));
  const close = marketOrder(btc, -0.01, 0.01, true);
  assert.equal(close.b, false);
  assert.equal(close.r, true);
  assert.ok(Number(close.p) < btc.markPx);
});

test('stops at the exchange sit on the far side of the position and reduce only', () => {
  const market = parsePerpMarket(fixture.metaAndAssetCtxs);
  const hype = market.get('HYPE')!;
  assert.equal(stopTrigger(50, 10, 0.2), 40);
  assert.equal(Math.round(stopTrigger(50, -10, 0.2) * 1e6) / 1e6, 60);
  const long = stopOrder(hype, 10, 40.123456);
  assert.equal(long.b, false);
  assert.equal(long.r, true);
  assert.deepEqual(long.t, { trigger: { isMarket: true, triggerPx: '40.123', tpsl: 'sl' } });
  assert.ok(Number(long.p) < 40.123);
  const short = stopOrder(hype, -10, 60);
  assert.equal(short.b, true);
  assert.ok(Number(short.p) > 60);
  assert.deepEqual(updateLeverageAction(hype.index, 2.4), { type: 'updateLeverage', asset: hype.index, isCross: true, leverage: 2 });
  assert.deepEqual(cancelAction([{ asset: 3, oid: 9 }]), { type: 'cancel', cancels: [{ a: 3, o: 9 }] });
});

test('the perps account, its positions and open orders from real answers', () => {
  const state = parsePerpState(fixture.clearinghouseState);
  assert.ok(state.accountValue > 0);
  assert.equal(state.positions.length, 3);
  const purr = state.positions.find((position) => position.coin === 'PURR')!;
  assert.ok(purr.size < 0);
  assert.equal(purr.cross, false);
  assert.equal(purr.leverage, 3);
  const btc = state.positions.find((position) => position.coin === 'BTC')!;
  assert.equal(btc.cross, true);
  assert.ok(btc.liquidationPx! > 0 && btc.liquidationPx! < btc.entryPx);
  assert.ok(state.maintenanceUsed > 0);
  assert.deepEqual(parsePerpState(null).positions, []);
  const orders = parseOpenOrders(fixture.frontendOpenOrders);
  assert.equal(orders.length, 2);
  assert.ok(orders.every((order) => order.isTrigger && order.reduceOnly && order.orderType === 'Stop Market'));
  assert.equal(orders.find((order) => order.coin === 'BTC')!.positionTpsl, true);
  assert.deepEqual(
    parseOrderStatuses({ statuses: [{ filled: { totalSz: '0.01', avgPx: '47200', oid: 5 } }, { resting: { oid: 6 } }, { error: 'Insufficient margin' }] }),
    [{ filled: { size: 0.01, avgPx: 47200, oid: 5 } }, { resting: { oid: 6 } }, { error: 'Insufficient margin' }],
  );
});

test('stops of the portfolio trader stay ahead of the liquidation price', () => {
  // 2×: 40 % below the price; a liquidation far below does not change it
  assert.equal(safeStopPx(3000, 1, perpsStopDistance(2), 1000), 1800);
  // cross margin with other positions: the liquidation at 2.000 $, the stop 3 % above it
  assert.ok(Math.abs(safeStopPx(3000, 1, perpsStopDistance(2), 2000) - 2060) < 1e-9);
  // short: the stop below a liquidation above
  assert.ok(Math.abs(safeStopPx(3000, -1, perpsStopDistance(2), 3800) - 3686) < 1e-9);
  assert.equal(safeStopPx(3000, -1, perpsStopDistance(2), undefined), 4200);
  // a stop the liquidation moved up to is not safe any more
  assert.equal(stopBeyondLiquidation(1, 1800, 1000), false);
  assert.equal(stopBeyondLiquidation(1, 1800, 1790), true);
  assert.equal(stopBeyondLiquidation(-1, 4200, 4300), false);
  assert.equal(stopBeyondLiquidation(-1, 4200, 4210), true);
  assert.equal(stopBeyondLiquidation(1, undefined, 1790), false);
  // the stop follows a rising price only by a third of its distance
  assert.equal(stopIsStale(3000, 1, 1800, 0.4), false);
  assert.equal(stopIsStale(3500, 1, 1800, 0.4), false);
  assert.equal(stopIsStale(4000, 1, 1800, 0.4), true);
});

test('hyperliquid perps: fills of a stop book the closed part at the exchange price, after fees', () => {
  const fills = parseFills([
    { coin: 'ETH', px: '3000', sz: '0.5', side: 'B', time: 1000, closedPnl: '0', fee: '0.6', oid: 7 },
    { coin: 'ETH', px: '2400', sz: '0.3', side: 'A', time: 5000, closedPnl: '-180', fee: '0.32', oid: 9 },
    { coin: 'ETH', px: '2390', sz: '0.2', side: 'A', time: 5000, closedPnl: '-122', fee: '0.21', oid: 9 },
    { coin: 'BTC', px: '1', sz: '1', side: 'A', time: 5000, closedPnl: '0', fee: '0', oid: 9 },
    { coin: 'ETH', px: 'x', sz: '1', side: 'A', time: 5000 },
  ]);
  assert.equal(fills.length, 4);
  // a long of 0.5 ETH closed by its stop (order 9): the sells only, at their average price
  const byStop = closedByFills(fills, 'ETH', 0.5, 0, 9)!;
  assert.ok(Math.abs(byStop.size - 0.5) < 1e-12);
  assert.ok(Math.abs(byStop.px - 2396) < 1e-9);
  assert.ok(Math.abs(byStop.profit - (-180 - 0.32 - 122 - 0.21)) < 1e-9);
  // by time: the buy before is no close of a long; a short of 0.5 is closed by buys only
  assert.ok(Math.abs(closedByFills(fills, 'ETH', 0.5, 2000)!.size - 0.5) < 1e-12);
  assert.equal(closedByFills(fills, 'ETH', 0.5, 6000), undefined);
  assert.ok(Math.abs(closedByFills(fills, 'ETH', -0.5, 0)!.px - 3000) < 1e-9);
  // never more than the position
  assert.ok(Math.abs(closedByFills(fills, 'ETH', 0.4, 0, 9)!.size - 0.4) < 1e-12);
  assert.deepEqual(userFillsRequest('0xabc', 1234.7), { type: 'userFillsByTime', user: '0xabc', startTime: 1234, aggregateByTime: true });
});

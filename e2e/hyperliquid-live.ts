// The app's Hyperliquid code against the real exchange, without money.
// 1. Every action the bots and the HyperCore card sign, sent with a throwaway key without an account: the server reads the
//    action (a wrong shape is refused before that), recovers the signer from the hash and names exactly this address.
// 2. The readers for positions, stops, fills and prices on the public accounts of traders of this minute.
// Needs api.hyperliquid.xyz. npm run check:hyperliquid
import { Wallet } from 'ethers';
import { HLP_VAULT, HYPE_CORE, HYPE_SYSTEM_ADDRESS, SPOT_ASSET_OFFSET, SPOT_SEND_FIELDS, USD_CLASS_TRANSFER_FIELDS, bigBlocksAction, coreNonce, exchangeBody, exchangeRequest, infoRequest, orderAction, parseExchange, parseSpotMarket, signL1Action, signUserAction, spotPrice, spotSendAction, usdClassTransferAction, vaultTransferAction, wireNumber } from '../src/hypercore.ts';
import { type PerpAsset, cancelAction, marketOrder, parseFills, parseOpenOrders, parsePerpMarket, parsePerpState, perpOrderAction, perpPrice, perpSize, stopOrder, updateLeverageAction, userFillsRequest } from '../src/hyperliquid-perps.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let bad = 0;
const check = (good: boolean, text: string) => {
  if (!good) bad++;
  console.log(`${good ? '✔' : '✘'} ${text}`);
};
const send = async (request: { url: string; body: string; headers: Record<string, string> }): Promise<{ status: number; text: string; json: any }> => {
  for (let tries = 0; ; tries++) {
    const response = await fetch(request.url, { method: 'POST', headers: request.headers, body: request.body, signal: AbortSignal.timeout(15_000) });
    const text = await response.text();
    if (response.status === 429 && tries < 4) {
      await wait(3000);
      continue;
    }
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: response.status, text, json };
  }
};
const info = async (body: Record<string, unknown>) => (await send(infoRequest(body))).json;

const market = parsePerpMarket(await info({ type: 'metaAndAssetCtxs' }));
const spot = parseSpotMarket(await info({ type: 'spotMetaAndAssetCtxs' }));
const coins = ['BTC', 'ETH', 'SOL', 'HYPE', 'DOGE', 'kPEPE'].map((name) => market.get(name)).filter((asset): asset is PerpAsset => !!asset);
check(market.size > 100 && coins.length === 6, `Markt gelesen: ${market.size} Perps, ${spot.pairs.length} Spot-Paare`);

console.log('\n=== Signaturen ===');
const key = new Wallet(Wallet.createRandom().privateKey);
const named = async (what: string, action: Record<string, unknown>, sign: (nonce: number) => ReturnType<typeof signL1Action>, nonce = coreNonce()) => {
  const answer = await send(exchangeRequest(exchangeBody(action, nonce, await sign(nonce))));
  const parsed = parseExchange(answer.json);
  const error = parsed.ok ? '' : parsed.error;
  check(answer.status === 200 && !parsed.ok && error.toLowerCase().includes(key.address.toLowerCase()), `${what}: HTTP ${answer.status}, ${parsed.ok ? 'angenommen?!' : (answer.json ? error : answer.text).replace(new RegExp(key.address, 'i'), '<die eigene Adresse>').slice(0, 140)}`);
  await wait(250);
};
const l1 = (action: Record<string, unknown>) => (nonce: number) => signL1Action(key, action, nonce);
for (const asset of coins) {
  const size = 60 / asset.markPx;
  const buy = perpOrderAction([marketOrder(asset, size, 0.01)]);
  await named(`${asset.name}: Kauf ${buy.orders[0]!.s} zu höchstens ${buy.orders[0]!.p}`, buy, l1(buy));
}
const [btc, eth] = coins as [PerpAsset, PerpAsset];
const reduce = perpOrderAction([marketOrder(btc, -0.001, 0.01, true)]);
await named('Verkauf, nur verkleinern', reduce, l1(reduce));
const stops = perpOrderAction([stopOrder(btc, 0.001, btc.markPx * 0.93), stopOrder(eth, -0.02, eth.markPx * 1.07)]);
await named('Zwei Stopps in einer Aktion (Long und Short)', stops, l1(stops));
for (const leverage of [1, 3]) {
  const action = updateLeverageAction(btc.index, leverage, true);
  await named(`Hebel ${leverage}× Cross`, action, l1(action));
}
const cancel = cancelAction([{ asset: btc.index, oid: 123_456_789_012 }, { asset: eth.index, oid: 7 }]);
await named('Zwei Orders zurücknehmen', cancel, l1(cancel));
const hype = spot.pairs.find((pair) => pair.base === HYPE_CORE.index && pair.quote === 0);
const hypePrice = coins[3]!.markPx;
const spotBuy = orderAction(SPOT_ASSET_OFFSET + (hype?.index ?? 107), true, spotPrice(hypePrice * 1.01, HYPE_CORE.szDecimals), wireNumber(1.25, HYPE_CORE.szDecimals));
await named('Spot-Kauf HYPE (Bein des Funding-Carry)', spotBuy, l1(spotBuy));
const blocks = bigBlocksAction(true);
await named('Große Blöcke', blocks, l1(blocks));
const vault = vaultTransferAction(HLP_VAULT, true, 12.34);
await named('HLP einzahlen', vault, l1(vault));
for (const toPerp of [true, false]) {
  const nonce = coreNonce();
  const action = usdClassTransferAction('12.34', toPerp, nonce);
  await named(`USDC ${toPerp ? 'Spot → Perps' : 'Perps → Spot'}`, action, () => signUserAction(key, action, 'HyperliquidTransaction:UsdClassTransfer', USD_CLASS_TRANSFER_FIELDS), nonce);
}
{
  const time = coreNonce();
  const action = spotSendAction(HYPE_SYSTEM_ADDRESS, HYPE_CORE, '0.5', time);
  await named('HYPE zurück nach HyperEVM', action, () => signUserAction(key, action, 'HyperliquidTransaction:SpotSend', SPOT_SEND_FIELDS), time);
}
// the other way round: a wrong hash must not name this address, else the checks above say nothing
{
  const action = updateLeverageAction(btc.index, 2, true);
  const nonce = coreNonce();
  const answer = parseExchange((await send(exchangeRequest(exchangeBody(updateLeverageAction(btc.index, 3, true), nonce, await signL1Action(key, action, nonce))))).json);
  check(!answer.ok && !answer.error.toLowerCase().includes(key.address.toLowerCase()), 'Gegenprobe: andere Aktion als unterschrieben, der Server nennt eine fremde Adresse');
}

console.log('\n=== Echte Konten lesen ===');
const users = new Set<string>();
for (const asset of coins) {
  const trades = (await info({ type: 'recentTrades', coin: asset.name })) as { users?: string[] }[];
  for (const trade of Array.isArray(trades) ? trades : []) for (const user of trade.users ?? []) users.add(user.toLowerCase());
}
const seen = { accounts: 0, positions: 0, shorts: 0, isolated: 0, orders: 0, triggers: 0, fills: 0, closing: 0 };
const wrong: string[] = [];
const near = (a: number, b: number, share: number, least = 0.02) => Math.abs(a - b) <= Math.max(least, Math.abs(b) * share);
for (const user of [...users].slice(0, 16)) {
  const [state, open, filled] = await Promise.all([info({ type: 'clearinghouseState', user }), info({ type: 'frontendOpenOrders', user }), info(userFillsRequest(user, Date.now() - 6 * 3_600_000))]);
  if (!state || !Array.isArray(open) || !Array.isArray(filled)) continue;
  seen.accounts++;
  const account = parsePerpState(state);
  // the exchange cuts the average entry after a few digits: up to one of the last is missing
  const entryStep = new Map<string, number>((state.assetPositions as { position: { coin: string; entryPx: string } }[]).map(({ position }) => [position.coin, 10 ** -(position.entryPx.split('.')[1]?.length ?? 0)]));
  for (const position of account.positions) {
    const asset = market.get(position.coin);
    if (!asset) continue;
    seen.positions++;
    if (position.size < 0) seen.shorts++;
    if (!position.cross) seen.isolated++;
    // value and profit follow from size, entry and mark: signs and units are read right
    if (!near(position.valueUsd, Math.abs(position.size) * asset.markPx, 0.02)) wrong.push(`${position.coin} Wert ${position.valueUsd} gegen ${Math.abs(position.size) * asset.markPx}`);
    const mark = position.valueUsd / Math.abs(position.size);
    if (!near(position.unrealizedPnl, position.size * (mark - position.entryPx), 0.001, Math.max(0.05, position.valueUsd * 2e-5, Math.abs(position.size) * entryStep.get(position.coin)! * 1.01))) wrong.push(`${position.coin} Gewinn ${position.unrealizedPnl} gegen ${position.size * (mark - position.entryPx)}`);
    if (perpSize(position.size, asset.szDecimals) !== wireNumber(Math.abs(position.size), 8)) wrong.push(`${position.coin} Größe ${position.size} → ${perpSize(position.size, asset.szDecimals)}`);
  }
  const orders = parseOpenOrders(open);
  if (orders.length !== open.length) wrong.push(`${open.length - orders.length} Orders nicht gelesen`);
  open.forEach((raw: Record<string, any>, i: number) => {
    const asset = market.get(raw.coin);
    if (!asset) return;
    seen.orders++;
    // a price the exchange holds is one it takes: the app's rounding must leave it as it is
    if (Number(raw.limitPx) > 0 && Number(perpPrice(Number(raw.limitPx), asset.szDecimals)) !== Number(raw.limitPx)) wrong.push(`${raw.coin} Preis ${raw.limitPx} → ${perpPrice(Number(raw.limitPx), asset.szDecimals)}`);
    if (raw.isTrigger) {
      seen.triggers++;
      const order = orders[i]!;
      if (!order.isTrigger || order.triggerPx !== Number(raw.triggerPx) || order.reduceOnly !== raw.reduceOnly) wrong.push(`${raw.coin} Stopp`);
      if (Number(perpPrice(Number(raw.triggerPx), asset.szDecimals)) !== Number(raw.triggerPx)) wrong.push(`${raw.coin} Auslöser ${raw.triggerPx} → ${perpPrice(Number(raw.triggerPx), asset.szDecimals)}`);
    }
  });
  const fills = parseFills(filled);
  if (fills.length !== filled.length) wrong.push(`${filled.length - fills.length} Ausführungen nicht gelesen`);
  seen.fills += fills.length;
  for (const raw of filled as Record<string, any>[]) {
    // closedByFills takes the closing side only: buys close a short, sells a long
    if (Number(raw.closedPnl) !== 0 && /^Close (Long|Short)$/.test(raw.dir)) {
      seen.closing++;
      if ((raw.side === 'B') !== (raw.dir === 'Close Short')) wrong.push(`Seite ${raw.side} bei ${raw.dir}`);
    }
  }
}
check(wrong.length === 0 && seen.positions > 20 && seen.orders > 20 && seen.fills > 100, `${seen.accounts} Konten: ${seen.positions} Positionen (${seen.shorts} Short, ${seen.isolated} isoliert), ${seen.orders} Orders (${seen.triggers} Stopps), ${seen.fills} Ausführungen (${seen.closing} schließende): Wert, Gewinn, Größe, Preise und Seiten stimmen`);
for (const line of wrong.slice(0, 12)) console.log(`  ${line}`);
console.log(bad ? `\n${bad} Fehler` : '\nAlles richtig');
process.exit(bad ? 1 : 0);

// Hyperliquid candles (1d, 4h, 1h) for the given coins, paged by 5000 candles; writes candles-<interval>.json
import fs from 'node:fs';
const coins = process.argv.slice(2);
const MS = { '1d': 86400000, '4h': 14400000, '1h': 3600000 };
async function snap(coin, interval, startTime, endTime) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime } }) });
    if (r.ok) return r.json();
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
  throw new Error('failed ' + coin);
}
for (const interval of ['1d', '4h', '1h']) {
  const out = {};
  for (const coin of coins) {
    const rows = new Map();
    let end = Date.now();
    for (let page = 0; page < 12; page++) {
      const start = end - 5000 * MS[interval];
      const got = await snap(coin, interval, Math.max(start, Date.parse('2021-01-01')), end);
      if (!got.length) break;
      for (const c of got) rows.set(c.t, [c.t, Number(c.c), Number(c.h), Number(c.l)]);
      const first = Math.min(...got.map((c) => c.t));
      if (first <= Date.parse('2021-01-02') || got.length < 10) break;
      end = first - 1;
      await new Promise((s) => setTimeout(s, 300));
    }
    out[coin] = [...rows.values()].sort((a, b) => a[0] - b[0]);
    console.log(interval, coin, out[coin].length, out[coin].length ? new Date(out[coin][0][0]).toISOString().slice(0, 10) : '-');
  }
  fs.writeFileSync(`candles-${interval}.json`, JSON.stringify(out));
}

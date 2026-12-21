// Fetch the longest candle history Hyperliquid gives per interval (max 5000 candles per call).
import { writeFileSync } from 'node:fs';
const coins = process.argv[2].split(',');
const intervals = { '5m': 5 * 60e3, '15m': 15 * 60e3, '1h': 3600e3 };
const out = process.argv[3];
for (const coin of coins) {
  for (const [iv, ms] of Object.entries(intervals)) {
    const end = Date.now();
    const start = end - 5000 * ms;
    const res = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval: iv, startTime: start, endTime: end } }),
    });
    const rows = await res.json();
    const data = rows.map((r) => [r.t, +r.o, +r.h, +r.l, +r.c, +r.v]);
    writeFileSync(`${out}/${coin}-${iv}.json`, JSON.stringify(data));
    console.log(coin, iv, data.length, new Date(data[0][0]).toISOString(), new Date(data.at(-1)[0]).toISOString());
    await new Promise((r) => setTimeout(r, 400));
  }
}

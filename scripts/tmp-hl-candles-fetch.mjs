// Fetches daily candles of Hyperliquid (max 5000) for the given coins into candles-1d.json
const coins = process.argv.slice(2);
const out = {};
const now = Date.now();
for (const coin of coins) {
  const body = { type: 'candleSnapshot', req: { coin, interval: '1d', startTime: now - 5001 * 86400000, endTime: now } };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const rows = await res.json();
      out[coin] = rows.map((r) => [r.t, Number(r.o), Number(r.h), Number(r.l), Number(r.c), Number(r.v)]);
      console.log(coin, rows.length, new Date(rows[0]?.t).toISOString().slice(0, 10));
      break;
    } catch (e) { console.log(coin, 'retry', String(e)); await new Promise((r) => setTimeout(r, 2000)); }
  }
  await new Promise((r) => setTimeout(r, 400));
}
const fs = await import('node:fs');
fs.writeFileSync('candles-1d.json', JSON.stringify(out));

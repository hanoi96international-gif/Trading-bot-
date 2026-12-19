// Arrowfarm (Robinhood Chain): selectors of the ArrowChef implementation, decoded via api.openchain.xyz (read only).
const { codeOf } = require('./lib.cjs');
(async () => {
  const hex = await codeOf(4663, '0xd43f983e497b6034ef54ddf7aa8daccf6cb2e395');
  const sels = [...new Set([...hex.matchAll(/63([0-9a-f]{8})(?:81)?14/g)].map((m) => '0x' + m[1]))];
  const r = await fetch('https://api.openchain.xyz/signature-database/v1/lookup?function=' + sels.join(',') + '&filter=true');
  const j = await r.json();
  for (const s of sels) console.log(s, (j.result.function[s] || []).map((x) => x.name).join(' | '));
})();

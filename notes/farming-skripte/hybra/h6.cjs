// Hybra: dispatcher selectors of a contract (or its implementation), named where a candidate matches. Read-only.
const { codeOf, impl, id } = require('./lib.cjs');
const A = process.argv[2];
const NAMES = (process.argv[3] || '').split(',').filter(Boolean);
(async () => {
  const i = await impl(999, A);
  const hex = (await codeOf(999, i || A)).slice(2);
  const found = new Set();
  for (let k = 0; k < hex.length - 12; k += 2) if (hex.slice(k, k + 2) === '63' && ['14', '81', '80'].includes(hex.slice(k + 10, k + 12))) found.add(hex.slice(k + 2, k + 10));
  const map = Object.fromEntries(NAMES.map((s) => [id(s).slice(2, 10), s]));
  console.log('impl', i, 'size', hex.length / 2);
  console.log([...found].sort().map((s) => `${s} ${map[s] || ''}`).join('\n'));
})();

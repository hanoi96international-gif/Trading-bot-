// Arrowfarm (Robinhood Chain): pool tokens of ArrowChef (deposit(address token, uint256 amount)) and whether any is an NFT (read only).
const { multi } = require('./mc.cjs');
const { q } = require('./lib.cjs');
const C = 4663;
const CHEF = '0x0591F89386eBfF9AA52903939774E218eA25eC55';
(async () => {
  const n = Number(await q(C, CHEF, 'poolLength()', 'uint256'));
  const toks = await multi(C, [...Array(n).keys()].map((i) => ({ to: CHEF, sig: 'poolTokens(uint256)', args: [i], out: 'address' })));
  const names = await multi(C, toks.map((t) => ({ to: t, sig: 'name()', out: 'string' })));
  const nft = await multi(C, toks.map((t) => ({ to: t, sig: 'supportsInterface(bytes4)', args: ['0x80ac58cd'], out: 'bool' })));
  const dec = await multi(C, toks.map((t) => ({ to: t, sig: 'decimals()', out: 'uint8' })));
  const kinds = {};
  toks.forEach((t, i) => { const k = /^Arrowfarm /.test(names[i] || '') ? 'arrowfarm-vault' : nft[i] ? 'erc721' : 'other'; kinds[k] = (kinds[k] || 0) + 1; if (k !== 'arrowfarm-vault') console.log(i, t, JSON.stringify(names[i]), 'decimals', dec[i], 'erc721', nft[i] ?? false); });
  console.log('pools', n, kinds, 'arrowPerSecond', await q(C, CHEF, 'arrowPerSecond()', 'uint256'), 'emissionEnd', await q(C, CHEF, 'emissionEnd()', 'uint256'));
})();

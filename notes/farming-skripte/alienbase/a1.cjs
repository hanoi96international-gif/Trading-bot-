// Alien Base (Base): pools of the reward distributor, their LP tokens and reward rates (read only).
const { multi } = require('./mc.cjs');
const { q, impl, code } = require('./lib.cjs');
const C = 8453;
const DIST = '0xe98af15fdc6f64ef81e53e0ae8ac8da31c577fc4';
(async () => {
  console.log('distributor code', await code(C, DIST), 'impl', await impl(C, DIST));
  const n = Number(await q(C, DIST, 'poolLength()', 'uint256'));
  console.log('poolLength', n);
  const infos = await multi(C, [...Array(n).keys()].map((i) => ({ to: DIST, sig: 'poolInfo(uint256)', args: [i], out: 'address,uint256,uint256,uint256,uint16,uint256,uint256' })));
  const rates = await multi(C, [...Array(n).keys()].map((i) => ({ to: DIST, sig: 'poolRewardsPerSec(uint256)', args: [i], out: 'address[],string[],uint256[],uint256[]' })));
  const lps = infos.map((x) => x && x[0]);
  const names = await multi(C, lps.map((a) => ({ to: a, sig: 'name()', out: 'string' })));
  const syms = await multi(C, lps.map((a) => ({ to: a, sig: 'symbol()', out: 'string' })));
  const nft = await multi(C, lps.map((a) => ({ to: a, sig: 'supportsInterface(bytes4)', args: ['0x80ac58cd'], out: 'bool' })));
  let paying = 0;
  for (let i = 0; i < n; i++) {
    const r = rates[i]; const perDay = r ? r[3].map((v, k) => `${(Number(v) / 10 ** Number(r[2][k]) * 86400).toFixed(1)} ${r[1][k]}`).join(' + ') : '-';
    const pays = r && r[3].some((v) => v > 0n); if (pays) paying++;
    if (pays || i < 3) console.log(i, lps[i], JSON.stringify(names[i]), syms[i], 'erc721', nft[i] ?? false, 'totalLp', infos[i] ? String(infos[i][6]) : '-', 'perDay', perDay);
  }
  console.log('paying pools', paying, 'of', n);
})();

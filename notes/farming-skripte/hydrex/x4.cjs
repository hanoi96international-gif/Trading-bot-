// Hydrex (Base): every pool of the voter, its gauge, stake token kind, reward rate and staked supply (read only).
const { multi } = require('./mc.cjs');
const { q } = require('./lib.cjs');
const C = 8453;
const VOTER = '0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b';
(async () => {
  const n = 440;
  const pools = await multi(C, [...Array(n).keys()].map((i) => ({ to: VOTER, sig: 'pools(uint256)', args: [i], out: 'address' })));
  const gauges = await multi(C, pools.map((p) => ({ to: VOTER, sig: 'gauges(address)', args: [p], out: 'address' })));
  const alive = await multi(C, gauges.map((g) => ({ to: VOTER, sig: 'isAlive(address)', args: [g], out: 'bool' })));
  const rt = await multi(C, gauges.map((g) => ({ to: g, sig: 'rewardToken()', out: 'address' })));
  const rr = await multi(C, gauges.map((g, i) => ({ to: g, sig: 'rewardRate(address)', args: [rt[i] || g], out: 'uint256' })));
  const ts = await multi(C, gauges.map((g) => ({ to: g, sig: 'totalSupply()', out: 'uint256' })));
  const st = await multi(C, gauges.map((g) => ({ to: g, sig: 'stakeToken()', out: 'address' })));
  const gsv = await multi(C, pools.map((p) => ({ to: p, sig: 'globalState()', out: 'uint160,int24,uint16,uint8,uint16,bool' })));
  const sym = await multi(C, pools.map((p) => ({ to: p, sig: 'symbol()', out: 'string' })));
  const ichiPool = await multi(C, pools.map((p) => ({ to: p, sig: 'pool()', out: 'address' })));
  const w = await multi(C, pools.map((p) => ({ to: VOTER, sig: 'weights(address)', args: [p], out: 'uint256' })));
  const kinds = {}; let rateSum = {}; const rows = [];
  for (let i = 0; i < n; i++) {
    const kind = gsv[i] ? 'algebra-pool' : ichiPool[i] ? 'ichi-vault' : 'other';
    kinds[kind] = (kinds[kind] || 0) + 1;
    const rate = rr[i] ? Number(rr[i]) / 1e18 * 86400 : 0;
    if (alive[i]) rateSum[kind] = (rateSum[kind] || 0) + rate;
    rows.push({ i, pool: pools[i], kind, sym: sym[i], stake: st[i] === pools[i] ? 'self' : st[i], alive: alive[i], rewardToken: rt[i], perDay: rate.toFixed(1), staked: ts[i] ? String(ts[i]) : '0', weight: w[i] ? (Number(w[i]) / 1e18).toFixed(0) : '0', comm: gsv[i] ? gsv[i][4] : '' });
  }
  console.log('kinds', kinds, 'reward/day by kind (alive gauges)', rateSum);
  console.log('reward tokens', [...new Set(rt.map(String))]);
  rows.filter((r) => Number(r.perDay) > 0).sort((a, b) => b.perDay - a.perDay).slice(0, 40).forEach((r) => console.log(JSON.stringify(r)));
  console.log('algebra pools with staked > 0:', rows.filter((r) => r.kind === 'algebra-pool' && r.staked !== '0').length);
})();

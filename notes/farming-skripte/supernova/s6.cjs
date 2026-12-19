// Supernova CL (Ethereum): NOVA price, NOVA pools for the reward swap, reward APR of a position of 1000 $ at ±0.5/1.5/3.5/10 %
// in each farmed pool, gas price. Read-only.
const { q } = require('./lib.cjs');
const { rpc } = require('./rpc.cjs');
const C = 1;
const FACTORY = '0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55';
const NOVA = '0x00Da8466B296E382E5Da2Bf20962D0cB87200c78';
const DEPLOYERS = { 1: '0xC815B4E0aBAe3155F8f4F9E404f17c9Fa6928eB8', 10: '0x1C798614ef4C6A8F8a1aaB25785714933E59E963',
  50: '0x44Acd9579650D300EbBEAc2E483b97FdCACdDDC0', 200: '0x42f5ecd6497d42e093de05bec73e33ceb82493da' };
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7', USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const POOLS = ['0xde758db54c1b4a87b06b34b30ef0a710dc35388f', '0x2beb35e78c9427899353c41c96bcc96c5647ec63', '0xa65637601a767e247b6e24613ab40f78ad559e71',
  '0xed1050e2fe96f7327dc659613c79e41458e9cf05', '0x55347b4ab701ab54ee394f20020175bb385ca725'];
const PRICE = { [WETH.toLowerCase()]: 0, [USDT.toLowerCase()]: 1, [USDC.toLowerCase()]: 1 };
(async () => {
  // NOVA pools of the CL factory
  for (const [ts, dep] of Object.entries(DEPLOYERS)) for (const t of [WETH, USDT, USDC]) {
    const p = await q(C, FACTORY, 'customPoolByPair(address,address,address)', 'address', [dep, NOVA, t]);
    if (!/^0x0+$/.test(p)) console.log('CL NOVA pool ts', ts, 'with', t, p, 'liquidity', await q(C, p, 'liquidity()', 'uint128'));
  }
  // basic pool NOVA/USDC (DefiLlama's fallback price)
  const basic = '0x4f20c37766759c3956f030d2e8749d493ef86e94';
  const r = await q(C, basic, 'getReserves()', 'uint256,uint256,uint256');
  const [t0, t1] = [await q(C, basic, 'token0()', 'address'), await q(C, basic, 'token1()', 'address')];
  const [r0, r1] = r.split(',').map(Number);
  const nova = t0.toLowerCase() === NOVA.toLowerCase() ? (r1 / 1e6) / (r0 / 1e18) : (r0 / 1e6) / (r1 / 1e18);
  console.log('basic pool', basic, t0, t1, 'stable', await q(C, basic, 'stable()', 'bool'), 'NOVA price $', nova, 'reserves', r0 / 1e18, r1 / 1e6);
  // WETH price from the WETH/USDT pool
  const gs = (await q(C, POOLS[0], 'globalState()', 'uint160,int24,uint16,uint16,uint16,bool')).split(',');
  const sp = Number(gs[0]) / 2 ** 96; const weth = sp * sp * 1e12; PRICE[WETH.toLowerCase()] = weth;
  console.log('WETH $', weth.toFixed(2));
  for (const pool of POOLS) {
    const [a, b] = [(await q(C, pool, 'token0()', 'address')).toLowerCase(), (await q(C, pool, 'token1()', 'address')).toLowerCase()];
    const [da, db] = [Number(await q(C, a, 'decimals()', 'uint8')), Number(await q(C, b, 'decimals()', 'uint8'))];
    const [sa, sb] = [await q(C, a, 'symbol()', 'string'), await q(C, b, 'symbol()', 'string')];
    const g = (await q(C, pool, 'globalState()', 'uint160,int24,uint16,uint16,uint16,bool')).split(',');
    const sqrtP = Number(g[0]) / 2 ** 96;
    const price1per0 = sqrtP * sqrtP * 10 ** (da - db); // token1 per token0
    const pa = PRICE[a] ?? (PRICE[b] !== undefined ? price1per0 * PRICE[b] : undefined);
    const pb = PRICE[b] ?? (pa !== undefined ? pa / price1per0 : undefined);
    const vp = await q(C, await q(C, pool, 'plugin()', 'address'), 'incentive()', 'address');
    const rate = Number((await q(C, vp, 'rewardRates()', 'uint128,uint128')).split(',')[0]) / 1e18;
    const vl = Number(await q(C, vp, 'currentLiquidity()', 'uint128'));
    const out = [`${sa}/${sb} ${pool} comm ${g[4]} rate ${rate.toFixed(4)} NOVA/s (${(rate * 86400 * nova).toFixed(0)} $/day) virtual L ${vl.toExponential(3)} prices ${pa?.toFixed(4)} ${pb?.toFixed(4)}`];
    for (const w of [0.5, 1.5, 3.5, 10]) {
      // position of 1000 $ in ±w %: L from amounts at the current price
      const sl = sqrtP * Math.sqrt(1 - w / 100), su = sqrtP * Math.sqrt(1 + w / 100);
      const per0 = (1 / sqrtP - 1 / su), per1 = (sqrtP - sl); // amounts per unit L in raw units
      const usdPerL = per0 / 10 ** da * pa + per1 / 10 ** db * pb;
      const L = 1000 / usdPerL;
      const share = L / (vl + L);
      const apr = rate * share * 31536000 * nova / 1000 * 100;
      out.push(`±${w}% ${apr.toFixed(1)}%`);
    }
    console.log(out.join(' | '));
  }
  const gp = await rpc(C, 'eth_gasPrice', []);
  console.log('gas price gwei', parseInt(gp.result, 16) / 1e9);
})();

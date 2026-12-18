const { call, code, sleep } = require('./rpc.js');
const C=999;
const j=(o)=>JSON.stringify(o,(k,v)=>typeof v==='bigint'?v.toString():v);
async function q(to,sig,out,args=[]){ await sleep(350); const r=await call(C,to,sig,args,out); return r.value!==undefined?r.value:('ERR:'+String(r.error).slice(0,50)); }
(async () => {
  const pools = { nest:'0xBE512f5881b85c48D9C17BC5bb2bE047d156D696', kitten:'0x65818645F86F5019680Ad79Ba7606943D672A5e9', hybra:'0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314', ramses:'0x5a177cF0EfFB7e0e7115D792E587c1A5a9CbC9D4', prjx:'0x6c9A33E3b592C0d65B3Ba59355d5Be0d38259285', hyperswap:'0xe712D505572b3f84C1B4deB99E1BeAb9dd0E23c9' };
  for (const [n,p] of Object.entries(pools)) {
    const r = { code: await code(C,p) };
    r.factory = await q(p,'factory()','address');
    r.plugin = await q(p,'plugin()','address');
    r.globalState = await q(p,'globalState()','uint160,int24,uint16,uint8,uint16,bool');
    r.slot0_6 = await q(p,'slot0()','uint160,int24,uint16,uint16,uint16,bool');
    r.gauge = await q(p,'gauge()','address');
    r.tickSpacing = await q(p,'tickSpacing()','int24');
    r.fee = await q(p,'fee()','uint24');
    r.liquidity = await q(p,'liquidity()','uint128');
    r.stakedLiquidity = await q(p,'stakedLiquidity()','uint128');
    console.log(n,p,j(r));
  }
})();

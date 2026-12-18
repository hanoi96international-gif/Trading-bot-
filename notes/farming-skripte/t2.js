const { call, code } = require('./rpc.js');
(async () => {
  const C=8453, FC='0xB781A7afCf46dEC1Fa16a722eFD25433D1B9F261', VOTER='0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b';
  const ef = await call(C,FC,'eternalFarming()',[],'address'); console.log('eternalFarming', ef);
  if (ef.value) { console.log('numOfIncentives', await call(C,ef.value,'numOfIncentives()',[],'uint256')); console.log('ef npm', await call(C,ef.value,'nonfungiblePositionManager()',[],'address')); }
  for (let i of [0,1,2,3,4,5,438,439]) {
    const p = await call(C,VOTER,'pools(uint256)',[i],'address');
    if (!p.value) { console.log(i,p); continue; }
    const g = await call(C,VOTER,'gauges(address)',[p.value],'address');
    const isPool = await call(C,p.value,'globalState()',[],'uint160,int24,uint16,uint8,uint16,bool');
    const sym = await call(C,p.value,'symbol()',[],'string');
    let gi={};
    if (g.value) { gi.code=await code(C,g.value); gi.tok=await call(C,g.value,'TOKEN()',[],'address'); gi.st=await call(C,g.value,'stakeToken()',[],'address'); gi.rr=await call(C,g.value,'rewardRate()',[],'uint256'); gi.rt=await call(C,g.value,'rewardToken()',[],'address'); gi.ts=await call(C,g.value,'totalSupply()',[],'uint256');}
    console.log(i,p.value,'sym',sym.value,'algebraPool',!isPool.error,'gauge',g.value,JSON.stringify(gi,(k,v)=>typeof v==='bigint'?v.toString():v));
  }
})();

const { q, sels, impl, codeOf, id, sleep } = require('./lib.js');
const C=999;
(async()=>{
  const D='0x742CAA5bA7C92ca6CFeBfD0e73c21739b3b65d5e';
  const i=await impl(C,D); const hex=(await codeOf(C,i||D)).slice(2);
  const sel=new Set(); for(let k=0;k<hex.length-10;k+=2){ if(hex.slice(k,k+2)==='63') sel.add(hex.slice(k+2,k+10)); }
  const names=['claimRewards','claimClGaugeRewards','claimClRewards','claimGaugeRewards','claimBribes','claimFees','distribute','distributeAll','gauges','poolForGauge','isAlive','length','pools','minter','ve','vote','reset','poke','gaugeFactory','claimRewardsCL','claimCLRewards','claimRewardsForTokenIds','emergencyWithdraw'];
  const args=['(address[])','(address[],uint8)','(address[],uint256[][],uint8)','(address[],uint256[][])','(address[],uint256[],uint8)','(address,uint256[],uint8)','(address)','(uint256)','()','(address[],address[][],uint256)','(address[],address[][])'];
  const m=new Map(); for(const n of names)for(const a of args)m.set(id(n+a).slice(2,10),n+a);
  console.log('impl',i,'size',hex.length/2);
  console.log('matched:',[...sel].filter(s=>m.has(s)).map(s=>m.get(s)).join(' | '));
  console.log('gauges(pool)=',await q(C,D,'gauges(address)','address',['0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314']),'length',await q(C,D,'length()','uint256'),'minter',await q(C,D,'minter()','address'));
})();

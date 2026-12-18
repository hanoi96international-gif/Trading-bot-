const { rpc, call, code, sleep } = require('./rpc.js');
const C=999;
async function q(to,sig,out,args=[]){ await sleep(450); const r=await call(C,to,sig,args,out); return r.value!==undefined?String(r.value):('ERR'); }
(async () => {
  const G='0x589bAED864e1bba3130A9f30434d475e9611edC4';
  for (const s of ['stakeToken()','token()','lpToken()','want()','asset()','vault()','underlying()','stakingToken()','TOKEN()','stake()','_stake()','LP()','lp()','pool()','strategy()','hypervisor()','rewardToken()','gaugeFactory()','voter()','minter()','owner()']) console.log(s, await q(G,s,'address'));
  for (const s of ['totalSupply()','rewardRate()','periodFinish()','DURATION()','lastUpdateTime()','rewardForDuration()']) console.log(s, await q(G,s,'uint256'));
  // raw push4 selectors in impl
  const r=await rpc(C,'eth_getCode',['0x78652f32fdcf241f75156dab53e99636dd9c6305','latest']); const hex=r.result.slice(2);
  const sel=new Set(); for(let i=0;i<hex.length-10;i+=2){ if(hex.slice(i,i+2)==='63'){ sel.add(hex.slice(i+2,i+10)); } }
  console.log('push4 count',sel.size, [...sel].slice(0,120).join(' '));
})();

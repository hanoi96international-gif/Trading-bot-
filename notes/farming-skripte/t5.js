const { call, code, sleep, selectors } = require('./rpc.js');
const C=999;
const j=(o)=>JSON.stringify(o,(k,v)=>typeof v==='bigint'?v.toString():v);
async function q(to,sig,out,args=[]){ await sleep(400); const r=await call(C,to,sig,args,out); return r.value!==undefined?r.value:('ERR:'+String(r.error).slice(0,50)); }
(async () => {
  for (const [n,pl] of [['nest','0xeEc55992DD52a787477e8763Ec2299E774C3E954'],['kitten','0xAF58De22c3C3E619cc9E81397B28371689895f68']]) {
    const r={code:await code(C,pl)};
    r.incentive=await q(pl,'incentive()','address');
    r.pool=await q(pl,'pool()','address');
    r.factory=await q(pl,'factory()','address');
    r.pluginFactory=await q(pl,'pluginFactory()','address');
    console.log(n,'plugin',pl,j(r));
    if (r.incentive && !String(r.incentive).startsWith('ERR') && r.incentive!=='0x0000000000000000000000000000000000000000') {
      const vp=r.incentive; const v={code:await code(C,vp)};
      v.farmingAddress=await q(vp,'farmingAddress()','address');
      v.rewardRates=await q(vp,'rewardRates()','uint128,uint128');
      v.currentLiquidity=await q(vp,'currentLiquidity()','uint128');
      v.rewardReserves=await q(vp,'rewardReserves()','uint128,uint128');
      console.log('  vpool',vp,j(v));
      if (v.farmingAddress && !String(v.farmingAddress).startsWith('ERR')) {
        const f=v.farmingAddress; const w={code:await code(C,f)};
        w.npm=await q(f,'nonfungiblePositionManager()','address');
        w.fc=await q(f,'farmingCenter()','address');
        w.num=await q(f,'numOfIncentives()','uint256');
        console.log('  farming',f,j(w));
        if (w.npm && !String(w.npm).startsWith('ERR')) {
          console.log('  npm name',await q(w.npm,'name()','string'),'factory',await q(w.npm,'factory()','address'),'poolDeployer',await q(w.npm,'poolDeployer()','address'),'farmingCenter',await q(w.npm,'farmingCenter()','address'),'WNativeToken',await q(w.npm,'WNativeToken()','address'),'totalSupply',await q(w.npm,'totalSupply()','uint256'));
        }
      }
    }
  }
})();

const { q, impl, sels, code, call, S, sleep } = require('./lib.js');
async function hyper(){
  const out=[];
  for (const p of ['0x71d1FDE797e1810711E4C9abcFcA6Ef04C266196','0x12Df9913E9E08453440e3C4B1aE73819160b513E']) {
    const pl=await q(999,p,'plugin()','address'); const gs=await q(999,p,'globalState()','uint160,int24,uint16,uint8,uint16,bool');
    const inc=pl!=='ERR'?await q(999,pl,'incentive()','address'):'ERR';
    let f='',npm='',fc='',num='',rates='',liq='';
    if(inc!=='ERR'&&!/^0x0+$/.test(inc)){ f=await q(999,inc,'farmingAddress()','address'); rates=await q(999,inc,'rewardRates()','uint128,uint128'); liq=await q(999,inc,'currentLiquidity()','uint128');
      if(f!=='ERR'){ npm=await q(999,f,'nonfungiblePositionManager()','address'); fc=await q(999,f,'farmingCenter()','address'); num=await q(999,f,'numOfIncentives()','uint256'); } }
    out.push(`kitten pool ${p} gs ${gs} plugin ${pl} incentive ${inc} farming ${f} npm ${npm} fc ${fc} numInc ${num} rates ${rates} vliq ${liq}`);
    if(npm&&npm!=='ERR') out.push(`  npm name ${await q(999,npm,'name()','string')} factory ${await q(999,npm,'factory()','address')} deployer ${await q(999,npm,'poolDeployer()','address')} fc ${await q(999,npm,'farmingCenter()','address')} wnative ${await q(999,npm,'WNativeToken()','address')}`);
  }
  const G='0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C';
  for (const [s,o] of [['nft()','address'],['rewardToken()','address'],['rewardRate()','uint256'],['periodFinish()','uint256'],['pool()','address'],['voter()','address'],['gaugeFactory()','address'],['feesVotingReward()','address'],['minter()','address'],['isPool()','bool']]) out.push(`hybra gauge ${s} ${await q(999,G,s,o)}`);
  const hs=await sels(999,G,['deposit(uint256)','withdraw(uint256)','getReward(uint256)','getReward(address)','earned(address,uint256)','stakedContains(address,uint256)','stakedValues(address)','rewardGrowthInside(uint256)','rewardRate()','rewardRateByEpoch(uint256)','periodFinish()','increaseStakedLiquidity(uint256,uint256,uint256,uint256,uint256,uint256)','decreaseStakedLiquidity(uint256,uint128,uint256,uint256,uint256)','onERC721Received(address,address,uint256,bytes)','nft()','left()','notifyRewardAmount(uint256)','collectFees()']);
  out.push('hybra gauge sels '+JSON.stringify(hs));
  return out;
}
async function others(){
  const out=[];
  for (const a of ['0x159a113e012593d9b3cc63ad45e30f0467e13ef3','0x71570b34d9200ffe5c3066f5a204f91229e7338e','0x4aa54fa62bc8f6052fb4d3494a3fa79741bda14c','0xb63d07cef74be747231d601bb2faa6b252c68106']) out.push(`fables ${a} code ${await code(4663,a)}`);
  const reg=await call(4663,'0x159a113e012593d9b3cc63ad45e30f0467e13ef3','activePools()',[],'tuple(tuple(address,address,uint24,int24,address),bytes32,bool)[]');
  if(reg.value){ out.push(`fables activePools ${reg.value.length}; first: ${reg.value.slice(0,4).map(x=>x[0][0]+'/'+x[0][1]+' fee '+x[0][2]+' ts '+x[0][3]+' hook '+x[0][4]+' active '+x[2]).join(' ; ')}`);} else out.push('fables activePools '+JSON.stringify(reg).slice(0,100));
  out.push('fables token symbol '+await q(4663,'0xb63d07cef74be747231d601bb2faa6b252c68106','symbol()','string'));
  for (const a of ['0x4cF1c47B95031cD2bb1d102021D8Ede60392971C','0x782355E7771A9Aa0834de4Ae981DCF3b7aeC11e6','0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA']) out.push(`alandale ${a} code ${await code(4663,a)}`);
  const ag=await call(4663,'0x4cF1c47B95031cD2bb1d102021D8Ede60392971C','poolToGauge(address)',['0x7A35168956F129c032eC035cC47383A605a71dF0'],'address'); out.push('alandale poolToGauge(USDG/WETH) '+S(ag));
  if(ag.value&&!/^0x0+$/.test(ag.value)){ out.push('  '+JSON.stringify(await sels(4663,ag.value,['deposit(uint256)','withdraw(uint256)','getReward(uint256)','getReward(address)','earned(uint256)','earned(address)','rewardRate()','balanceOf(address)','TOKEN()','onERC721Received(address,address,uint256,bytes)','farmingCenter()','eternalFarming()']))); for (const s of ['TOKEN()','rewardToken()','stakeToken()']) out.push(`  gauge ${s} `+await q(4663,ag.value,s,'address')); }
  const GM='0x19a410046Afc4203AEcE5fbFc7A6Ac1a4F517AE2'; out.push(`supernova gaugeManager code ${await code(1,GM)}`);
  return out;
}
Promise.all([hyper(),others()]).then(([a,b])=>{console.log(a.join('\n'));console.log(b.join('\n'));});

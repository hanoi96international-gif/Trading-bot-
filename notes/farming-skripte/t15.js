const { q, sels, rpc, sleep } = require('./lib.js');
const { block, logs } = require('./rpc.js');
const C=999;
(async()=>{
  const P=process.argv[2];
  const head=await block(C); const cnt={}; const txs=new Set();
  for(let i=0;i<Number(process.argv[3]||4);i++){ await sleep(800); const ls=await logs(C,{address:P,fromBlock:'0x'+(head-1000*(i+1)+1).toString(16),toBlock:'0x'+(head-1000*i).toString(16)}); if(!Array.isArray(ls)){console.log('err',JSON.stringify(ls).slice(0,150));continue}
    for(const l of ls){ if(l.topics.length===3){ const s='0x'+l.topics[1].slice(26); cnt[s]=(cnt[s]||0)+1; } } }
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,8); console.log(top);
  for(const [a] of top){ console.log(a,'factory',await q(C,a,'factory()','address'),'poolDeployer',await q(C,a,'poolDeployer()','address'),'WNative',await q(C,a,'WNativeToken()','address'));
    const s=await sels(C,a,['exactInputSingle((address,address,address,address,uint256,uint256,uint256,uint160))','exactInputSingle((address,address,address,uint256,uint256,uint256,uint160))','quoteExactInputSingle((address,address,address,uint256,uint160))','quoteExactInputSingle(address,address,address,uint256,uint160)']); console.log('  ',JSON.stringify(s.found)); }
})();

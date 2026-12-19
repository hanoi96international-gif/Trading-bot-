const RPC='https://rpc.mainnet.chain.robinhood.com';
const {ethers}=require('/home/user/Trading-bot-/node_modules/ethers');
const starts={'0x5Eb87F69bE00Df39981622Fd60A8De4b7837e080':54592934,'0x08E52564Bad99E05a694b4809F397edcA417A080':54592992,'0xcA89f079AF00f752bfD3C345358Dc38d4d73e080':54593032,'0x594e8e6281eDf2d363a0293a50004Cf868E7a080':54593074,'0x66622f77B797D506e5376F7798b67ab288966080':37277340,'0xA0E8fBFf13E24Af2b5e61A72800E08a161bDe080':37277395,'0x79576FBAD6e83915630BBB5D5658483F05532080':41265062,'0x70a9A88402989226847Ec122043CE5e7FF462080':41265104,'0x67D86050d22D574Df046F3D90F722045F714e080':41265151,'0x06a889870C8f83640D6816319f72e2aA579b6080':41265183,'0xB608a78761f179f7C56f15E7D13921B92F00a080':44872063,'0xA4570C37590E45f0b06898123D4de16307A32080':44872109,'0x8AF95932eC4484fb10C641a4cBcf19a798cB2080':44872153};
let n=0, limited=0;
async function rpc(method,params){for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,Number(process.env.GAP??250)));n++;const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const j=await r.json();if(j.error&&(j.error.code===429||/too many/i.test(j.error.message))){limited++;await new Promise(r=>setTimeout(r,3000));continue;}return j;}}
const owner=process.argv[2];
(async()=>{
  const t0=Date.now();
  const latest=parseInt((await rpc('eth_blockNumber',[])).result,16);
  const T=ethers.id('Transfer(address,address,address,uint256,uint256)');
  const to=ethers.zeroPadValue(owner,32);
  const ids=new Set();
  for (const [hook,start] of Object.entries(starts)) {
    for (let from=start; from<=latest; from+=10_000_000) {
      const end=Math.min(latest, from+10_000_000-1);
      const res=await rpc('eth_getLogs',[{address:hook,topics:[T,null,to],fromBlock:'0x'+from.toString(16),toBlock:'0x'+end.toString(16)}]);
      if (res.error) { console.log('ERR', JSON.stringify(res.error)); return; }
      for (const l of res.result) ids.add(BigInt(l.topics[3]).toString());
    }
  }
  console.log('requests', n, 'limited', limited, 'ms', Date.now()-t0, 'ranges', ids.size);
  const r=await fetch('https://www.fables.fi/api/indexer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'ranges',address:owner.toLowerCase(),off:'0'})});
  const body=await r.json();
  const fromIdx=new Set((body?.data?.Position??[]).map(x=>BigInt(x.range_id).toString()));
  console.log('indexer', fromIdx.size, 'only in logs', [...ids].filter(x=>!fromIdx.has(x)).length, 'only in indexer', [...fromIdx].filter(x=>!ids.has(x)).length);
  if (!fromIdx.size) console.log(JSON.stringify(body).slice(0,300));
})();

const RPC='https://rpc.mainnet.chain.robinhood.com';
const {ethers}=require('/home/user/Trading-bot-/node_modules/ethers');
const hooks=['0x5Eb87F69bE00Df39981622Fd60A8De4b7837e080','0x08E52564Bad99E05a694b4809F397edcA417A080','0xcA89f079AF00f752bfD3C345358Dc38d4d73e080','0x594e8e6281eDf2d363a0293a50004Cf868E7a080','0x66622f77B797D506e5376F7798b67ab288966080','0xA0E8fBFf13E24Af2b5e61A72800E08a161bDe080','0x79576FBAD6e83915630BBB5D5658483F05532080','0x70a9A88402989226847Ec122043CE5e7FF462080','0x67D86050d22D574Df046F3D90F722045F714e080','0x06a889870C8f83640D6816319f72e2aA579b6080','0xB608a78761f179f7C56f15E7D13921B92F00a080','0xA4570C37590E45f0b06898123D4de16307A32080','0x8AF95932eC4484fb10C641a4cBcf19a798cB2080'];
async function rpc(method,params){for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,500));try{const r=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});const j=await r.json();if(j.error&&j.error.code===429){await new Promise(r=>setTimeout(r,3000*(i+1)));continue;}return j;}catch(e){await new Promise(r=>setTimeout(r,1000*(i+1)));}}}
const T=ethers.id('Transfer(address,address,address,uint256,uint256)');
const ZERO=ethers.zeroPadValue('0x00',32);
(async()=>{
  const latest=parseInt((await rpc('eth_blockNumber',[])).result,16);
  const W=10_000_000;
  for (const hook of hooks) {
    let first;
    for (let from=0; from<=latest && first===undefined; from+=W) {
      const to=Math.min(latest, from+W-1);
      const res=await rpc('eth_getLogs',[{address:hook,topics:[T,ZERO],fromBlock:'0x'+from.toString(16),toBlock:'0x'+to.toString(16)}]);
      if (res.error) { console.log(hook, from, JSON.stringify(res.error).slice(0,200)); break; }
      if (res.result.length) first=parseInt(res.result[0].blockNumber,16);
    }
    console.log(hook, first);
  }
})();

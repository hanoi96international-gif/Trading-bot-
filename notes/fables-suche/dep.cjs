const RPC='https://rpc.mainnet.chain.robinhood.com';
const {ethers}=require('/home/user/Trading-bot-/node_modules/ethers');
async function rpc(method,params){for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,400));const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const j=await r.json();if(j.error&&j.error.code===429){await new Promise(r=>setTimeout(r,3000));continue;}return j;}}
(async()=>{
  const latest=parseInt((await rpc('eth_blockNumber',[])).result,16);
  const hook='0x594e8e6281eDf2d363a0293a50004Cf868E7a080';
  const D=ethers.id('Deposited(address,uint256,uint128)');
  const T=ethers.id('Transfer(address,address,address,uint256,uint256)');
  const res=await rpc('eth_getLogs',[{address:hook,topics:[D],fromBlock:'0x'+(latest-3000000).toString(16),toBlock:'0x'+latest.toString(16)}]);
  const d=res.result.at(-1); console.log('deposited', d.transactionHash, 'owner', d.topics[1], 'range', d.topics[2]);
  const rc=(await rpc('eth_getTransactionReceipt',[d.transactionHash])).result;
  for (const l of rc.logs.filter(l=>l.address.toLowerCase()===hook.toLowerCase())) console.log(l.topics[0]===T?'Transfer':l.topics[0]===D?'Deposited':l.topics[0].slice(0,10), l.topics.slice(1).map(t=>t.slice(0,12)+'…'+t.slice(-6)).join(' '));
})();

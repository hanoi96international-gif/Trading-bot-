const { rpc, call, code, sleep, block, logs, id } = require('./rpc.js');
const C=999; const TRANSFER=id('Transfer(address,address,uint256)');
async function q(to,sig,out,args=[]){ await sleep(400); const r=await call(C,to,sig,args,out); return r.value!==undefined?String(r.value):('ERR'); }
(async () => {
  const NEST='0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035';
  const cands=['0x23ebcd701fd92867235aeb0174b7c444b9b2b3ad','0xdb544d63d32d9f3e52ff3a8bfe2a374df0463f8d','0xff0124cf664240e5573282511042d7033c3f22ea','0x23d95b24ad0c1ff48816a87e1e65dac4fa883afb','0x8f10b468b06c6fd214b65f87778827f7d113f996','0x46511ff0fbd4b4016395e00f6902f6ba62a4034c','0x3692dea4346c95eb3957d8022c40373ab2a21369','0xe8824947475e8ffcd2690076a5a9fd178a136a4e'];
  const head=await block(C);
  for (const a of cands){
    const c=await code(C,a);
    const r={code:c, name:await q(a,'name()','string'), symbol:await q(a,'symbol()','string'), rewardToken:await q(a,'rewardToken()','address'), npm:await q(a,'nonfungiblePositionManager()','address'), voter:await q(a,'voter()','address'), pool:await q(a,'pool()','address'), bal:await q(NEST,'balanceOf(address)','uint256',[a])};
    // one tx where it sends NEST
    await sleep(600);
    const ls=await logs(C,{address:NEST,topics:[TRANSFER,'0x'+'0'.repeat(24)+a.slice(2)],fromBlock:'0x'+(head-3000).toString(16),toBlock:'0x'+head.toString(16)});
    let sel='';
    if(Array.isArray(ls)&&ls.length){ const tx=await rpc(C,'eth_getTransactionByHash',[ls[0].transactionHash]); sel=tx.result?tx.result.to+' '+tx.result.input.slice(0,10):'';}
    console.log(a,JSON.stringify(r),'sendTx->',sel);
  }
})();

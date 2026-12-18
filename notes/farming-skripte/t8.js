const { rpc, call, code, sleep } = require('./rpc.js');
const C=999;
async function q(to,sig,out,args=[]){ await sleep(500); const r=await call(C,to,sig,args,out); return r.value!==undefined?(typeof r.value==='object'?r.value.map(String).join(','):String(r.value)):('ERR '+String(r.error).slice(0,40)); }
(async () => {
  const V='0x566bdc5444fd5fe5d93ec379Bd66eC861ddbA901', POOL='0xBE512f5881b85c48D9C17BC5bb2bE047d156D696', G='0xff0124cf664240e5573282511042d7033c3f22ea';
  console.log('voter code',await code(C,V));
  for (const [s,o,a] of [['length()','uint256'],['pools(uint256)','address',[0]],['gauges(address)','address',[POOL]],['gaugeForPool(address)','address',[POOL]],['poolToGauge(address)','address',[POOL]],['minter()','address'],['ve()','address'],['_ve()','address'],['base()','address'],['emissionsToken()','address'],['gaugeManager()','address'],['clGaugeFactory()','address'],['gaugeFactory()','address']]) console.log('voter',s,await q(V,s,o,a||[]));
  console.log('G code',await code(C,G));
  for (const [s,o,a] of [['pool()','address'],['stake()','address'],['TOKEN()','address'],['rewardToken()','address'],['minter()','address'],['owner()','address'],['activePeriod()','uint256'],['active_period()','uint256'],['weekly()','uint256'],['epochCount()','uint256'],['emission()','uint256']]) console.log('G',s,await q(G,s,o,a||[]));
})();

const { rpc, id, sleep } = require('./rpc.js');
const fs=require('fs');
const [,,chain,...addrs]=process.argv;
const sigs=fs.readFileSync(__dirname+'/sels.txt','utf8').trim().split('\n');
(async()=>{ for(const a of addrs){ await sleep(500); const r=await rpc(Number(chain),'eth_getCode',[a,'latest']); const hex=r.result||''; console.log(a,'size',(hex.length-2)/2); console.log('  has:',sigs.filter(s=>hex.includes(id(s).slice(2,10))).join(' | ')); }})();

// Checks the FABLES claim tree: download https://fables-proofs.s3.amazonaws.com/stream/latest.json as stream-latest.json first.
const { rpc, call } = require('./rpc.cjs');
const { AbiCoder, keccak256, concat } = require('ethers');
const fs=require('fs'); const d=JSON.parse(fs.readFileSync('stream-latest.json','utf8'));
const STREAM='0x4aa54fa62bc8f6052fb4d3494a3fa79741bda14c', VOTER='0x71570b34d9200ffe5c3066f5a204f91229e7338e';
const enc=AbiCoder.defaultAbiCoder();
const leafHash=(k,id,c)=>keccak256(keccak256(enc.encode(['uint8','uint256','uint256'],[k,id,c])));
const verify=(leaf,proof,root)=>{ let h=leaf; for(const p of proof){ const [a,b]=h.toLowerCase()<p.toLowerCase()?[h,p]:[p,h]; h=keccak256(concat([a,b])); } return h.toLowerCase()===root.toLowerCase(); };
(async()=>{
  let ok=0,bad=0; for (const l of d.leaves.slice(0,200)) { const h=leafHash(l.kind,BigInt(l.id),BigInt(l.cumulative)); if(h===l.leafHash && verify(h,l.proof,d.root)) ok++; else bad++; } console.log('leaves verified',ok,'bad',bad);
  const rc=await call(4663,STREAM,'rootCount()',[],'uint256'); console.log('rootCount',String(rc.value));
  for (let i=0n;i<3n;i++){ const r=await rpc(4663,'eth_call',[{to:STREAM,data:'0xca2869a0'+(rc.value-1n-i).toString(16).padStart(64,'0')},'latest']); console.log('rootAt',String(rc.value-1n-i), r.result&&r.result.slice(0,66+64*3)); }
  console.log('latest.json root',d.root,'asOf',d.asOf);
  // claimedOf for the first kind-0 leaf
  const l=d.leaves.find(x=>x.kind===0); const key=keccak256(enc.encode(['uint8','uint256'],[0,BigInt(l.id)]));
  const keyChain=await call(4663,STREAM,'keyOf(uint8,uint256)',[0,BigInt(l.id)],'bytes32'); console.log('keyOf matches',keyChain.value===key);
  const cl=await call(4663,STREAM,'claimedOf(bytes32)',[key],'uint256'); console.log('claimedOf',String(cl.value),'cumulative',l.cumulative);
  for (const [n,s,o,a] of [['startAt','startAt()','uint256',[]],['weeklyBudget(2971)','weeklyBudget(uint256)','uint256',[2971]],['minter','minter()','address',[]],['currentEpoch','currentEpoch()','uint256',[]]]) { const r=await call(4663,n==='currentEpoch'?VOTER:STREAM,s,a,o); console.log(n,String(r.value??r.error)); }
  for (const id of ['0xbac3aa3b91584a53a579b3c999a56756e954e59247e497bad1d25a4334bde551','0xfed6a0bfe2390b71837220ce02cf736852aa1b3c37513f27c4c10f51e0f34b79','0x988f3b6ceec4795e0d6d28a054af87ffbcbdeee2566f72ae391da5f109bd485f']) { const e=await call(4663,VOTER,'isGaugeEarning(bytes32)',[id],'bool'); const k=await call(4663,VOTER,'isGaugeKilled(bytes32)',[id],'bool'); console.log(id.slice(0,10),'earning',e.value??e.error,'killed',k.value??k.error); }
})();

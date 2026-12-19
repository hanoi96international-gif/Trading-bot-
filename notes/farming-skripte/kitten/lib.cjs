const { rpc, call, code, sleep, id } = require('./rpc.cjs');
const S=(v)=>v.value!==undefined?(Array.isArray(v.value)?v.value.map(String).join(','):String(v.value)):'ERR';
async function q(C,to,sig,out,args=[]){ if(C==999) await sleep(450); return S(await call(C,to,sig,args,out)); }
const IMPL='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const BEACON='0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
async function impl(C,a){ if(C==999) await sleep(400); let r=await rpc(C,'eth_getStorageAt',[a,IMPL,'latest']); let v=r.result&&'0x'+r.result.slice(26); if(v&&!/^0x0+$/.test(v)) return v;
  if(C==999) await sleep(400); r=await rpc(C,'eth_getStorageAt',[a,BEACON,'latest']); v=r.result&&'0x'+r.result.slice(26); if(v&&!/^0x0+$/.test(v)){ const b=await call(C,v,'implementation()',[],'address'); return b.value||null; }
  // EIP-1167 minimal proxy
  if(C==999) await sleep(400); const c=await rpc(C,'eth_getCode',[a,'latest']); const m=/^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/i.exec(c.result||''); return m?'0x'+m[1]:null; }
async function codeOf(C,a){ if(C==999) await sleep(400); const r=await rpc(C,'eth_getCode',[a,'latest']); return r.result||''; }
// selectors present in the bytecode of a (or its implementation)
async function sels(C,a,list){ const i=await impl(C,a); const hex=(await codeOf(C,i||a)); return { impl:i, size:(hex.length-2)/2, found:list.filter(s=>hex.includes(id(s).slice(2,10))), missing:list.filter(s=>!hex.includes(id(s).slice(2,10))) }; }
module.exports={q,impl,sels,codeOf,S,sleep,code,call,rpc,id};

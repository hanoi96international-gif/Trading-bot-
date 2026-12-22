// Reads Kamino vaults (addresses from DefiLlama) on the chain: allocations, what can be withdrawn at once, limits.
const RPC='https://solana-rpc.publicnode.com';
const A='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58=(b)=>{let n=0n;for(const x of b)n=n*256n+BigInt(x);let s='';while(n>0n){s=A[Number(n%58n)]+s;n/=58n}for(const x of b){if(x)break;s='1'+s}return s};
const rpc=async(method,params)=>{for(let i=0;i<5;i++){const r=await fetch(RPC,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const t=await r.text();try{const j=JSON.parse(t);if(j.result!==undefined)return j.result;console.log(method,JSON.stringify(j.error).slice(0,200))}catch{console.log(method,r.status,t.slice(0,100))}await new Promise(z=>setTimeout(z,1500*(i+1)))}};
const get=async(list)=>{const out=[];for(let i=0;i<list.length;i+=5){const r=await rpc('getMultipleAccounts',[list.slice(i,i+5),{encoding:'base64'}]);out.push(...r.value.map(a=>a&&Buffer.from(a.data[0],'base64')))}return out};
const u64=(b,o)=>b.readBigUInt64LE(o),u128=(b,o)=>u64(b,o)+(u64(b,o+8)<<64n),pk=(b,o)=>b58(b.subarray(o,o+32));
const SF=2n**60n;
const vaults=process.argv.slice(2);
const states=await get(vaults);
for(let v=0;v<vaults.length;v++){const s=states[v];if(!s||s.length!==62552){console.log(vaults[v],'kein Vault',s?.length);continue}
 const dec=Number(u64(s,112)),unit=10**dec;const name=s.subarray(58528,58568).toString().replace(/\0+$/,'');
 const alloc=[];for(let i=0;i<25;i++){const o=312+2160*i;const r=pk(s,o);if(r==='1'.repeat(32))continue;alloc.push({r,ct:u64(s,o+32+32+8+8+8+8+1008),w:u64(s,o+64),cap:u64(s,o+72)})}
 const rs=await get(alloc.map(a=>a.r));let inv=0,free=Number(u64(s,224)),liq=[];
 alloc.forEach((a,i)=>{const r=rs[i];const avail=u64(r,224),bor=u128(r,232)/SF,fees=(u128(r,344)+u128(r,360)+u128(r,376))/SF,sup=u64(r,2592);const total=avail+bor-fees;const val=sup?Number(a.ct)*Number(total)/Number(sup):0;inv+=val;const can=Math.min(val,Number(avail));free+=can;liq.push(`${a.r.slice(0,4)} ${(val/unit/1e6).toFixed(2)}M frei ${(Number(avail)/unit/1e6).toFixed(2)}M util ${(100*Number(bor)/Number(total||1n)).toFixed(0)}% cap ${u64(r,5432)} q ${u64(r,6968)} matur ${u64(r,5776)} status ${r[4856]} perm ${u64(r,5800)}`)});
 const aum=inv+Number(u64(s,224));const shares=Number(u64(s,232));
 console.log(`\n${vaults[v]} „${name}“ mint ${pk(s,80).slice(0,5)} AUM ${(aum/unit/1e6).toFixed(2)}M idle ${(Number(u64(s,224))/unit).toFixed(0)} sofort abziehbar ${(free/unit/1e6).toFixed(2)}M (${(100*free/aum).toFixed(0)}%) Anteil ${(aum/shares).toFixed(5)} perf ${u64(s,256)}bps mgmt ${u64(s,264)}bps`);
 console.log(`  minDep ${u64(s,58408)} minWd ${u64(s,58416)} crank ${u64(s,58440)} depCap ${u64(s,58736)} pen ${u64(s,58680)}/${u64(s,58688)}bps farm ${pk(s,58600).slice(0,6)} flc ${pk(s,58696).slice(0,6)} perm ${pk(s,58840).slice(0,6)} rewards/s ${u64(s,58744)} left ${u64(s,58760)} lut ${pk(s,58568).slice(0,6)} tokenProg ${pk(s,152).slice(0,8)}`);
 liq.forEach(l=>console.log('   ',l));}

// Look up selectors and event topics in the openchain signature database (cached in sigcache.json).
const fs=require('fs'); const F=__dirname+'/sigcache.json';
const cache=fs.existsSync(F)?JSON.parse(fs.readFileSync(F,'utf8')):{};
async function lookup(kind, list){ // kind: function|event
  const need=[...new Set(list)].filter(x=>!(kind+x in cache));
  for(let i=0;i<need.length;i+=40){ const part=need.slice(i,i+40);
    const r=await fetch(`https://api.openchain.xyz/signature-database/v1/lookup?${kind}=${part.join(',')}&filter=true`); const j=await r.json();
    for(const x of part){ const hit=j.result&&j.result[kind]&&j.result[kind][x]; cache[kind+x]=hit?hit.map(h=>h.name):[]; } }
  fs.writeFileSync(F,JSON.stringify(cache)); return Object.fromEntries(list.map(x=>[x,cache[kind+x]]));
}
function push4(hex){ const out=[]; const b=hex.slice(2); for(let i=0;i<b.length;i+=2){ const op=parseInt(b.slice(i,i+2),16); if(op===0x63){ out.push('0x'+b.slice(i+2,i+10)); i+=8; } else if(op>=0x60&&op<=0x7f){ i+=(op-0x5f)*2; } } return [...new Set(out)]; }
module.exports={lookup,push4};

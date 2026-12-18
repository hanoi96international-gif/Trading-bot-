const fs=require('fs');
const d=JSON.parse(fs.readFileSync(__dirname+'/pools.json')).data;
const APP=new Set(['Base','Ethereum','Robinhood Chain','Arbitrum','OP Mainnet','Optimism','Ink','BSC','Polygon','Avalanche','Unichain','Xlayer','Mantle','Hyperliquid L1','Arc','Solana']);
const rew=d.filter(p=>APP.has(p.chain)&&p.apyReward>0);
console.log('pools on app chains',d.filter(p=>APP.has(p.chain)).length,'with apyReward>0',rew.length);
const g={};
for(const p of rew){const k=p.project;(g[k]=g[k]||[]).push(p)}
const rows=Object.entries(g).map(([k,ps])=>({k,n:ps.length,tvl:ps.reduce((s,p)=>s+p.tvlUsd,0),rewUsd:ps.reduce((s,p)=>s+p.tvlUsd*p.apyReward/100,0),multi:ps.filter(p=>p.exposure==='multi').length,chains:[...new Set(ps.map(p=>p.chain))].join('/')}));
rows.sort((a,b)=>b.rewUsd-a.rewUsd);
for(const r of rows.slice(0,150))console.log(r.k.padEnd(32),String(r.n).padStart(4),'multi',String(r.multi).padStart(4),(r.tvl/1e6).toFixed(1).padStart(8)+'M','rew/yr',(r.rewUsd/1e6).toFixed(2).padStart(7)+'M',r.chains);

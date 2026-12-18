const fs=require('fs');
const d=JSON.parse(fs.readFileSync(__dirname+'/pools.json')).data;
const APP=new Set(['Base','Ethereum','Robinhood Chain','Arbitrum','OP Mainnet','Ink','BSC','Polygon','Avalanche','Unichain','Xlayer','Mantle','Hyperliquid L1','Arc','Solana']);
const projs=process.argv.slice(2);
for(const pr of projs){
  const ps=d.filter(p=>APP.has(p.chain)&&p.project===pr);
  const r=ps.filter(p=>p.apyReward>0);
  const byChain={};for(const p of ps){const c=byChain[p.chain]=byChain[p.chain]||{n:0,tvl:0,nr:0,tvlr:0,rew:0,tokens:new Set()};c.n++;c.tvl+=p.tvlUsd;if(p.apyReward>0){c.nr++;c.tvlr+=p.tvlUsd;c.rew+=p.tvlUsd*p.apyReward/100;(p.rewardTokens||[]).forEach(t=>c.tokens.add(t))}}
  console.log('=== '+pr+' total pools',ps.length,'reward pools',r.length);
  for(const [c,v] of Object.entries(byChain))console.log('  ',c,'pools',v.n,'tvl',(v.tvl/1e6).toFixed(2)+'M','rewardPools',v.nr,'tvlR',(v.tvlr/1e6).toFixed(2)+'M','rew/yr',(v.rew/1e6).toFixed(2)+'M','tokens',[...v.tokens].join(','));
  r.sort((a,b)=>b.tvlUsd-a.tvlUsd);
  for(const p of r.slice(0,6))console.log('    ',p.chain,p.symbol.padEnd(22),(p.tvlUsd/1e3).toFixed(0).padStart(7)+'k','base',(p.apyBase??0).toFixed(1),'rew',(p.apyReward??0).toFixed(1),'m30',(p.apyMean30d??0).toFixed(1),'meta',p.poolMeta,'days',p.count, (p.rewardTokens||[]).join(','));
  const aprs=r.map(p=>p.apyReward).sort((a,b)=>a-b); if(aprs.length) console.log('    median rew APR',aprs[Math.floor(aprs.length/2)].toFixed(1),'TVL-weighted',(r.reduce((s,p)=>s+p.tvlUsd*p.apyReward,0)/r.reduce((s,p)=>s+p.tvlUsd,0)).toFixed(1));
}

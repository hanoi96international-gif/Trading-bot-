const { rpc, call, code, sleep, block, logs, id } = require('./rpc.js');
const C=999;
const TRANSFER=id('Transfer(address,address,uint256)');
(async () => {
  const NEST='0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035';
  const head = await block(C); console.log('head',head);
  const senders={}, receivers={}; let n=0;
  for (let i=0;i<12;i++){
    const to=head-i*1000, from=to-999;
    await sleep(800);
    const ls = await logs(C,{address:NEST,topics:[TRANSFER],fromBlock:'0x'+from.toString(16),toBlock:'0x'+to.toString(16)});
    if(!Array.isArray(ls)){console.log('err',JSON.stringify(ls).slice(0,200));continue}
    for(const l of ls){n++;const f='0x'+l.topics[1].slice(26),t='0x'+l.topics[2].slice(26);senders[f]=(senders[f]||0)+1;receivers[t]=(receivers[t]||0)+1}
  }
  console.log('transfers',n);
  console.log('top senders',Object.entries(senders).sort((a,b)=>b[1]-a[1]).slice(0,12));
  console.log('top receivers',Object.entries(receivers).sort((a,b)=>b[1]-a[1]).slice(0,8));
})();

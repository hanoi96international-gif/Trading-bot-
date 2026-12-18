const { rpc } = require('./rpc.cjs'); const {lookup,push4}=require('./sigs.cjs');
(async()=>{ for (const [n,a] of [['hookETHUSDG','0x06a889870C8f83640D6816319f72e2aA579b6080'],['hookMain','0x08E52564Bad99E05a694b4809F397edcA417A080'],['voter','0x71570b34d9200ffe5c3066f5a204f91229e7338e'],['stream','0x4aa54fa62bc8f6052fb4d3494a3fa79741bda14c'],['registry','0x159a113e012593d9b3cc63ad45e30f0467e13ef3'],['vault10901','0x4646f69726ba1880f85ca18e26af9514c39cb5ac'],['r5501','0x5155dd83f0f1d71889c7d27932883c536d14dba1']]) {
  const c=(await rpc(4663,'eth_getCode',[a,'latest'])).result; const s=push4(c); const m=await lookup('function',s);
  console.log('==',n,a,(c.length-2)/2); for(const [k,v] of Object.entries(m)) if(v.length) console.log('  ',k,v.slice(0,3).join(' | ')); console.log('   unknown:',Object.entries(m).filter(([k,v])=>!v.length).map(([k])=>k).join(' '));
 } })();

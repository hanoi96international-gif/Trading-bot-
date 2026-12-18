const { rpc, call, code, sleep, id } = require('./rpc.js');
const C=999;
const IMPL='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const BEACON='0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
async function impl(a){ await sleep(400); let r=await rpc(C,'eth_getStorageAt',[a,IMPL,'latest']); let v=r.result&&'0x'+r.result.slice(26); if(v&&!/^0x0+$/.test(v))return v; await sleep(400); r=await rpc(C,'eth_getStorageAt',[a,BEACON,'latest']); v=r.result&&'0x'+r.result.slice(26); if(v&&!/^0x0+$/.test(v)){ const b=await call(C,v,'implementation()',[],'address'); return 'beacon '+v+' -> '+b.value;} return null; }
(async () => {
  for (const a of ['0x566bdc5444fd5fe5d93ec379Bd66eC861ddbA901','0xff0124cf664240e5573282511042d7033c3f22ea','0x589bAED864e1bba3130A9f30434d475e9611edC4','0x574f6865140e6929bDed24596D78a8D9c07E356d','0xeEc55992DD52a787477e8763Ec2299E774C3E954']) {
    console.log(a,'code',await code(C,a),'impl',await impl(a));
  }
})();

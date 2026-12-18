const { call, code, rpc } = require('./rpc.cjs');
const { q, sels, impl } = require('./lib.cjs');
const C=4663;
(async()=>{
  for (const a of ['0x159a113e012593d9b3cc63ad45e30f0467e13ef3','0x71570b34d9200ffe5c3066f5a204f91229e7338e','0x4aa54fa62bc8f6052fb4d3494a3fa79741bda14c','0xb63d07cef74be747231d601bb2faa6b252c68106']) console.log('code', a, await code(C,a), 'impl', await impl(C,a));
  const reg=await call(C,'0x159a113e012593d9b3cc63ad45e30f0467e13ef3','activePools()',[],'tuple(tuple(address,address,uint24,int24,address),bytes32,bool)[]');
  if(reg.value){ console.log('activePools', reg.value.length); for (const x of reg.value) console.log(' ', x[0][0], x[0][1], 'fee', x[0][2], 'ts', x[0][3], 'hook', x[0][4], 'id', x[1], 'active', x[2]); } else console.log(reg);
  console.log('token symbol', await q(C,'0xb63d07cef74be747231d601bb2faa6b252c68106','symbol()','string'), await q(C,'0xb63d07cef74be747231d601bb2faa6b252c68106','name()','string'), await q(C,'0xb63d07cef74be747231d601bb2faa6b252c68106','decimals()','uint8'), await q(C,'0xb63d07cef74be747231d601bb2faa6b252c68106','totalSupply()','uint256'));
})();

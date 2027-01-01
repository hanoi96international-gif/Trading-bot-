import { app, until } from './cdp.mjs'; const a = await app(process.env.PKG);
for (const [n, url] of [['dlmm', 'https://dlmm.datapi.meteora.ag/pools?page=1&page_size=1'], ['fremd', 'https://example.org/']]) {
  console.log(await a.js(`(()=>{const h=window.__aeroHttp;const k='__p_${n}';window[k]='';const id=${n === 'dlmm' ? 987654321 : 987654322};if(typeof h==='function'){window.__aeroHttp=function(...x){if(x[0]===id){window[k]=JSON.stringify(x).slice(0,300)||'?';return}return h.apply(this,x)}}else return typeof h+' '+Object.keys(h||{});AeroNative.httpRequest(id,'GET','${url}','','{}',60000);return 'gefragt'})()`));
  try { console.log(n, await until(n, () => a.js(`window['__p_${n}']`), 24)); } catch (e) { console.log(n, e.message); }
}
process.exit(0);

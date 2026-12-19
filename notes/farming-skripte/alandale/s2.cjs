// Alandale: implementation behind a proxy (EIP-1967) and the selectors of its dispatcher, named over openchain
// (signature database) where it knows them. Usage: node s2.cjs <address> [...]
const { rpc } = require('./rpc.cjs');
const C = 4663;
const IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const BEACON = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
function selectors(hex) {
  const out = new Set();
  const b = Buffer.from(hex.slice(2), 'hex');
  for (let i = 0; i < b.length - 5; i++) {
    if (b[i] === 0x63) { // PUSH4
      const sel = b.subarray(i + 1, i + 5).toString('hex');
      const next = b[i + 5];
      if (next === 0x14 || next === 0x81 || next === 0x80 || next === 0x82 || next === 0x11 || next === 0x10) out.add(sel); // EQ / DUP / GT / LT after it
    }
    if (b[i] >= 0x60 && b[i] <= 0x7f) i += b[i] - 0x5f;
  }
  return [...out];
}
(async () => {
  for (const addr of process.argv.slice(2)) {
    let target = addr;
    const slot = await rpc(C, 'eth_getStorageAt', [addr, IMPL, 'latest']);
    const impl = '0x' + (slot.result ?? '0x').slice(-40);
    if (/[1-9a-f]/.test(impl.slice(2))) { target = impl; console.log(addr, '-> implementation', impl); }
    const beacon = await rpc(C, 'eth_getStorageAt', [addr, BEACON, 'latest']);
    if (/[1-9a-f]/.test((beacon.result ?? '0x0').slice(2))) console.log(addr, 'beacon', beacon.result);
    const codeHex = (await rpc(C, 'eth_getCode', [target, 'latest'])).result ?? '0x';
    const sels = selectors(codeHex);
    console.log(target, 'size', (codeHex.length - 2) / 2, 'selectors', sels.length);
    let names = {};
    try {
      const r = await fetch(`https://api.openchain.xyz/signature-database/v1/lookup?function=${sels.map((s) => '0x' + s).join(',')}&filter=true`);
      const j = await r.json();
      names = j.result?.function ?? {};
    } catch (e) { console.log('openchain:', e.message); }
    for (const s of sels.sort()) console.log('  0x' + s, (names['0x' + s] ?? []).map((x) => x.name).join(' | '));
  }
})();

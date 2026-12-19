// Hybra: which of the given addresses is a router of Hybra's factory (factory(), WETH9(), Slipstream exactInputSingle). Read-only.
const { q, sels } = require('./lib.cjs');
const F = '0x32b9dA73215255d50D84FeB51540B75acC1324c2'.toLowerCase();
(async () => {
  for (const a of process.argv.slice(2)) {
    const f = await q(999, a, 'factory()', 'address');
    const s = await sels(999, a, ['exactInputSingle((address,address,int24,address,uint256,uint256,uint256,uint160))', 'quoteExactInputSingle((address,address,uint256,int24,uint160))', 'multicall(bytes[])']);
    console.log(a, 'factory', f, f.toLowerCase() === F ? 'HYBRA' : '', 'WETH9', await q(999, a, 'WETH9()', 'address'), 'size', s.size, 'has', s.found.join(' '));
  }
})();

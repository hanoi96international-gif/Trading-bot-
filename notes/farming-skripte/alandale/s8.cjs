// Alandale: the server's claim fits claim(uint256,uint256,bytes) at the GaugeRewarder: eth_call from the wallet
// (nothing is sent) for the first wallet of a claim event; also the same call from another address must revert.
const { rpc, block } = require('./rpc.cjs');
const { Interface, getAddress } = require('ethers');
const C = 4663;
const REWARDER = '0x8A76f49e091F21C896122B4879541930322b799D';
const iface = new Interface(['function claim(uint256 totalAmount, uint256 deadline, bytes signature)']);
(async () => {
  const latest = await block(C);
  let wallet;
  for (let to = latest; !wallet && to > latest - 3_000_000; to -= 100_000) {
    const r = await rpc(C, 'eth_getLogs', [{ address: REWARDER, fromBlock: '0x' + (to - 99_999).toString(16), toBlock: '0x' + to.toString(16), topics: ['0x34fcbac0073d7c3d388e51312faf357774904998eeb8fca628b9e6f65ee1cbf7'] }]);
    for (const log of r.result ?? []) { wallet = getAddress('0x' + log.data.slice(26, 66)); break; }
  }
  const res = await (await fetch(`https://app.alandale.xyz/api/claim?address=${wallet.toLowerCase()}`)).json();
  const data = iface.encodeFunctionData('claim', [BigInt(res.totalAmount), BigInt(res.deadline), res.signature]);
  const asWallet = await rpc(C, 'eth_call', [{ from: wallet, to: REWARDER, data }, 'latest']);
  const gas = await rpc(C, 'eth_estimateGas', [{ from: wallet, to: REWARDER, data }]);
  const other = await rpc(C, 'eth_call', [{ from: '0x000000000000000000000000000000000000dEaD', to: REWARDER, data }, 'latest']);
  console.log('als Wallet:', asWallet.error ? asWallet.error.message : 'geht durch', 'Gas', gas.result ? parseInt(gas.result, 16) : gas.error?.message);
  console.log('andere Adresse:', other.error ? `${other.error.message} ${other.error.data ?? ''}` : 'geht durch (!)');
  console.log('Frist der Signatur', new Date(Number(res.deadline) * 1000).toISOString());
})();

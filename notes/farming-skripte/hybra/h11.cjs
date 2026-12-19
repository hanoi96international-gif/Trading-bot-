// Hybra: earned() of staked positions as their owner sees it. The gauge only answers its depositor (msg.sender), so the
// code of Multicall3 is placed at the owner's own address for one eth_call (state override): its calls then come from
// the owner. Read-only (eth_call).
const { Interface } = require('ethers');
const fs = require('fs');
const { rpc } = require('./rpc.cjs');
const MC_CODE = fs.readFileSync(__dirname + '/../../../e2e/multicall3.runtime.hex', 'utf8').trim();
const mc = new Interface(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])']);
const g = new Interface(['function earned(uint256) view returns (uint256)']);
const [gauge, owner, ...ids] = process.argv.slice(2);
(async () => {
  const data = mc.encodeFunctionData('aggregate3', [ids.map((tokenId) => ({ target: gauge, allowFailure: true, callData: g.encodeFunctionData('earned', [tokenId]) }))]);
  const r = await rpc(999, 'eth_call', [{ from: owner, to: owner, data }, 'latest', { [owner]: { code: MC_CODE.startsWith('0x') ? MC_CODE : '0x' + MC_CODE } }]);
  if (r.error) return console.log('error', JSON.stringify(r.error));
  mc.decodeFunctionResult('aggregate3', r.result)[0].forEach((x, i) => console.log(ids[i], x.success ? 'staked, earned ' + g.decodeFunctionResult('earned', x.returnData)[0] : 'not staked by owner'));
  const single = await rpc(999, 'eth_call', [{ from: owner, to: gauge, data: g.encodeFunctionData('earned', [ids[0]]) }, 'latest']);
  console.log('single eth_call from owner:', single.result ? BigInt(single.result) : JSON.stringify(single.error));
})();

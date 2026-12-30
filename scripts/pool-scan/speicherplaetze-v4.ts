// Where Uniswap V4's position manager keeps positionInfo (slot 9) and poolKeys (slot 10), looked up on Ink.
import { AbiCoder, Contract, keccak256, toBeHex } from 'ethers';
import { dexContracts } from '../../src/dexes.ts';
import { providerOf } from '../finder-list.ts';
const coder = AbiCoder.defaultAbiCoder();
const id = '57073';
const npm = dexContracts('uniswap-v4', id)!.positionManager;
const provider = providerOf(id);
const c = new Contract(npm, ['function nextTokenId() view returns (uint256)', 'function positionInfo(uint256) view returns (uint256)', 'function poolKeys(bytes25) view returns (address,address,uint24,int24,address)', 'function poolManager() view returns (address)'], provider);
const next = Number(await c.nextTokenId!());
let info = 0n; let token = next - 1;
for (; token > next - 60; token--) { info = await c.positionInfo!(token); if (info) break; }
console.log('Position', token, 'info', toBeHex(info, 32), 'Manager', await c.poolManager!());
const poolId25 = toBeHex(info, 32).slice(0, 52);
const key = await c.poolKeys!(poolId25);
console.log('Pool', poolId25, [...key].map(String).join(' '));
for (let slot = 0; slot < 30; slot++) {
  const a = await provider.getStorage(npm, keccak256(coder.encode(['uint256', 'uint256'], [token, slot])));
  const b = await provider.getStorage(npm, keccak256(coder.encode(['bytes32', 'uint256'], [poolId25.padEnd(66, '0'), slot])));
  if (BigInt(a) === info) console.log('positionInfo an Slot', slot);
  if (BigInt(b) !== 0n) console.log('Slot', slot, 'poolKeys?', b);
}
process.exit(0);

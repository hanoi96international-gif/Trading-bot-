// Which DEX a pool belongs to is read from its chain, never believed: the factory must name it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, Interface, type Provider, ZeroAddress, getAddress, id, makeError } from 'ethers';
import { dexContracts, DEX_IDS } from '../src/dexes.ts';
import { isV3Style } from '../src/dex-adapter.ts';
import { PoolVerifier, guessV4Key } from '../src/pool-verify.ts';
import { pairKey, poolIdOf } from '../src/uniswap-v4.ts';

const INK = '57073';
const USDG = '0xe343167631d89b6ffc58b88d6b7fb0228795491d';
const WSPYX = '0xe7e553cd128f0011777323a0b44a7b96ea1cb540';
const at = (digit: string) => `0x${digit.repeat(40)}`;
const [REAL, COPY, PAIR, OTHER, ODD, DEAD] = ['a', 'b', 'c', 'd', 'e', 'f'].map(at) as [string, string, string, string, string, string];
const coder = AbiCoder.defaultAbiCoder();
const factoryFor = (manager: string): string => getAddress(`0x${id(manager.toLowerCase()).slice(-40)}`);
const uniswap = dexContracts('uniswap-v3', INK)!;
const FACTORY = factoryFor(uniswap.positionManager);
const pools = new Interface(['function factory() view returns (address)', 'function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)', 'function tickSpacing() view returns (int24)', 'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)', 'function getReserves() view returns (uint112,uint112,uint32)', 'function getPool(address,address,uint24) view returns (address)']);

/** A chain with one real pool, a contract that only claims to be one, a V2 pair, a foreign DEX, something else, and a pool the node is silent about. */
function chain(): Provider {
  const revert = () => {
    throw makeError('execution reverted', 'CALL_EXCEPTION', { action: 'call', data: '0x', reason: null, transaction: { to: null, data: '0x' }, invocation: null, revert: null } as never);
  };
  const managers = new Set(DEX_IDS.flatMap((dex) => (isV3Style(dex) ? [dexContracts(dex, INK)?.positionManager.toLowerCase()] : [])));
  return {
    call: async ({ to, data }: { to: string; data: string }) => {
      const address = to.toLowerCase();
      const call = pools.parseTransaction({ data });
      const answer = (types: string[], values: unknown[]) => coder.encode(types, values);
      if (managers.has(address)) return call?.name === 'factory' ? answer(['address'], [factoryFor(to)]) : revert();
      if (address === FACTORY.toLowerCase()) return call?.name === 'getPool' ? answer(['address'], [Number(call.args[2]) === 500 ? REAL : ZeroAddress]) : revert();
      if (address === DEAD) throw new Error('HTTP 429');
      switch (call?.name) {
        case 'factory':
          if (address === ODD) return revert();
          return answer(['address'], [address === REAL || address === COPY ? FACTORY : at('9')]);
        case 'getReserves':
          return address === PAIR ? answer(['uint112', 'uint112', 'uint32'], [1, 1, 1]) : revert();
        case 'token0':
          return answer(['address'], [WSPYX]);
        case 'token1':
          return answer(['address'], [USDG]);
        case 'fee':
          return answer(['uint24'], [500]);
        case 'tickSpacing':
          return answer(['int24'], [10]);
        case 'slot0':
          // a quarter of the fees stays with the protocol (4 for both tokens)
          return answer(['uint160', 'int24', 'uint16', 'uint16', 'uint16', 'uint8', 'bool'], [2n ** 96n, 0, 0, 1, 1, 0x44, true]);
      }
      return revert();
    },
    resolveName: async (name: string) => name,
  } as unknown as Provider;
}

test('verify: the pool its factory names is the DEX\'s, with its fee and what it leaves the positions', async () => {
  const verifier = new PoolVerifier(chain);
  assert.deepEqual(await verifier.verify(INK, getAddress(REAL)), { pool: { chainId: INK, address: REAL, dex: 'uniswap-v3', fee: 500, share: 0.75, tokens: [WSPYX, USDG] } });
});

test('verify: every other pool is refused with its reason, a silent node is no verdict', async () => {
  const verifier = new PoolVerifier(chain);
  const why = async (address: string) => (await verifier.verify(INK, address)).refused;
  assert.equal(await why(COPY), 'anderer DEX', 'sagt nur, es sei von Uniswap: die Factory kennt es nicht');
  assert.equal(await why(PAIR), 'V2');
  assert.equal(await why(OTHER), 'anderer DEX');
  assert.equal(await why(ODD), 'andere Bauart');
  assert.equal(await why('metric:usdg'), 'andere Bauart', 'gar keine Adresse');
  assert.equal(await why(DEAD), 'stumm');
});

test('verify: the key of a V4 pool is guessed from its tokens and proves itself by its hash', () => {
  const key = pairKey(USDG, WSPYX, 3_000, 60, ZeroAddress);
  assert.deepEqual(guessV4Key(poolIdOf(key), [WSPYX, USDG]), key);
  const hook = at('8');
  const hooked = pairKey(USDG, WSPYX, 0x800000, 10, hook);
  assert.equal(guessV4Key(poolIdOf(hooked), [WSPYX, USDG]), undefined, 'ohne den Hook nicht zu finden');
  assert.deepEqual(guessV4Key(poolIdOf(hooked), [WSPYX, USDG], [ZeroAddress, hook]), hooked);
  assert.equal(guessV4Key(`0x${'12'.repeat(32)}`, [WSPYX, USDG]), undefined);
});

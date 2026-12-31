// Which DEX a pool belongs to is read from its chain, never believed: the factory must name it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, Interface, type Provider, ZeroAddress, getAddress, id, makeError } from 'ethers';
import { dexContracts, DEX_IDS } from '../src/dexes.ts';
import { isV3Style } from '../src/dex-adapter.ts';
import { contractSaysNo } from '../src/apr.ts';
import { type KeptVerdict, PoolVerifier, dexesOn, guessV4Key, keptVerdict, lastVerdicts, verdictCounts } from '../src/pool-verify.ts';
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
const pools = new Interface(['function factory() view returns (address)', 'function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)', 'function tickSpacing() view returns (int24)', 'function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)', 'function getReserves() view returns (uint112,uint112,uint32)', 'function getPool(address,address,uint24) view returns (address)', 'function feeAmountTickSpacing(uint24) view returns (int24)']);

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
      if (address === FACTORY.toLowerCase() && call?.name === 'feeAmountTickSpacing') return answer(['int24'], [10]);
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

test('verify: a V4 pool with the chain\'s own coin is refused on Arc, where nothing wraps it, and nowhere else', async () => {
  const BTC = at('8');
  const v4 = new Interface(['function poolKeys(bytes25) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)']);
  const verdict = async (chainId: string, coin: string) => {
    const key = { currency0: coin, currency1: BTC, fee: 500, tickSpacing: 10, hooks: ZeroAddress };
    const node = { call: async ({ data }: { data: string }) => {
      if (v4.parseTransaction({ data })?.name === 'poolKeys') return v4.encodeFunctionResult('poolKeys', [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]);
      throw nodeError('execution reverted');
    }, resolveName: async (name: string) => name } as unknown as Provider;
    return new PoolVerifier(() => node).verify(chainId, poolIdOf(key));
  };
  assert.deepEqual(await verdict('5042', ZeroAddress), { refused: 'andere Bauart', detail: 'die eigene Münze der Chain' });
  assert.equal((await verdict('5042', '0x3600000000000000000000000000000000000000')).pool?.dex, 'uniswap-v4', 'mit dem Token USDC geht er');
  assert.equal((await verdict(INK, ZeroAddress)).pool?.dex, 'uniswap-v4', 'ETH lässt sich einwickeln');
});

/** The way ethers hands on an error answer of the node to an eth_call: always as CALL_EXCEPTION. */
const nodeError = (message: string, data: string | null = null) =>
  makeError('missing revert data', 'CALL_EXCEPTION', { action: 'call', data, reason: null, transaction: { to: null, data: '0x' }, invocation: null, revert: null, info: { error: { code: -32016, message } } } as never);

test('verify: a busy node is no verdict, although ethers reports it like a contract that says no', async () => {
  // 27.12.2026: Base's node was too busy for a while, and 77 real pools counted as "another kind of pool" for 90 days
  for (const words of ['over rate limit', 'no backend is currently healthy to serve traffic', 'header not found', 'Too many requests, please slow down']) {
    const busy = new PoolVerifier(() => {
      const node = chain();
      return { ...node, call: async (tx: { to: string; data: string }) => {
        if (tx.data.startsWith(pools.getFunction('factory')!.selector) && tx.to.toLowerCase() === REAL) throw nodeError(words);
        return node.call(tx);
      } } as unknown as Provider;
    });
    assert.equal((await busy.verify(INK, REAL)).refused, 'stumm', words);
    assert.equal(contractSaysNo(nodeError(words)), false, words);
  }
  for (const words of ['execution reverted', 'invalid opcode: INVALID', 'out of gas', 'EVM error: StackUnderflow', 'OutOfGas']) assert.equal(contractSaysNo(nodeError(words)), true, words);
  assert.equal(contractSaysNo(nodeError('whatever', '0x08c379a0')), true, 'mit den Daten eines Reverts');
  assert.equal(contractSaysNo(makeError('HTTP 503', 'SERVER_ERROR', { request: 'x' } as never)), false);
});

test('verify: "another DEX" is forgotten where the app knows other DEXes since', () => {
  // (31.12.2026: CommunityV3 was built in, its 66 pools with 19.7 million $ stayed out on the word of an earlier run)
  const checked: Record<string, KeptVerdict> = {
    '1:0xa': { at: 5, refused: 'anderer DEX', twice: true },
    '1:0xb': { at: 5, refused: 'V2' },
    '1:0xc': { at: 5, pool: { chainId: '1', address: '0xc', dex: 'uniswap-v3', fee: 500, tokens: ['0x1', '0x2'] } },
    '8453:0xd': { at: 5, refused: 'anderer DEX', twice: true },
  };
  const now = { '1': dexesOn('1'), '8453': dexesOn('8453') };
  assert.deepEqual(lastVerdicts(checked, now), checked);
  assert.deepEqual(Object.keys(lastVerdicts(checked, { ...now, '1': now['1'].replace(/community-v3 0x[0-9a-f]{40}, /, '') })), ['1:0xb', '1:0xc', '8453:0xd']);
  assert.deepEqual(Object.keys(lastVerdicts(checked, {})), ['1:0xb', '1:0xc'], 'der erste Lauf mit dieser Regel');
  // what is remembered: each DEX with its contracts, so also a DEX that moved to new ones
  assert.match(now['1'], /community-v3 0x[0-9a-f]{40}, .*uniswap-v4 0x[0-9a-f]{40}/);
  assert.notEqual(now['1'], now['8453']);
});

test('verify: a refusal counts for long only once a second run got it too', () => {
  const HOUR = 3_600_000;
  const pool = { chainId: INK, address: REAL, dex: 'uniswap-v3' as const, fee: 500, tokens: [WSPYX, USDG] as [string, string] };
  const once = keptVerdict(undefined, { refused: 'andere Bauart' }, 0)!;
  assert.deepEqual(once, { at: 0, refused: 'andere Bauart' });
  assert.deepEqual([verdictCounts(once, HOUR), verdictCounts(once, 3 * HOUR)], [true, false], 'der nächste Lauf fragt noch einmal');
  // (the entries of the runs before this rule are such ones: they are all asked for again)
  assert.equal(verdictCounts({ at: 0, refused: 'anderer DEX' }, 47 * HOUR), false);
  // … but for what the chain proved: finding the key of a Uniswap V4 pool again takes a search through old logs
  assert.deepEqual((['V2', 'Hook redet mit'] as const).map((refused) => verdictCounts({ at: 0, refused }, 47 * HOUR)), [true, true]);
  const twice = keptVerdict(once, { refused: 'andere Bauart' }, 5 * HOUR)!;
  assert.deepEqual([twice.twice, verdictCounts(twice, 60 * 24 * HOUR), verdictCounts(twice, 100 * 24 * HOUR)], [true, true, false]);
  assert.equal(keptVerdict(once, { refused: 'V2' }, 5 * HOUR)!.twice, undefined, 'zweimal etwas anderes ist keine Bestätigung');
  assert.deepEqual(keptVerdict(twice, { pool }, 9 * HOUR), { at: 9 * HOUR, pool });
  // no answer changes nothing that is known, and a pool that was one stays one
  const good: KeptVerdict = { at: 0, pool };
  assert.equal(keptVerdict(good, { refused: 'stumm' }, HOUR), undefined);
  assert.equal(keptVerdict(good, { refused: 'andere Bauart' }, 80 * HOUR), undefined);
  assert.equal(keptVerdict(good, { refused: 'Hook zu teuer' }, 80 * HOUR)!.refused, 'Hook zu teuer', 'was ein Hook nimmt, ändert sich');
  assert.deepEqual(keptVerdict(undefined, { refused: 'stumm' }, HOUR), { at: HOUR, refused: 'stumm' });
  assert.equal(verdictCounts({ at: HOUR, refused: 'stumm' }, HOUR), false);
  assert.deepEqual([verdictCounts(good, 71 * HOUR), verdictCounts(good, 73 * HOUR), verdictCounts(undefined, 0)], [true, false, false]);
});

test('verify: a pair the factory does not answer for is not one without pools', async () => {
  const verifier = new PoolVerifier(chain);
  assert.deepEqual(await verifier.poolsOfPair(INK, WSPYX, USDG, ['uniswap-v3']), [REAL]);
  const busy = new PoolVerifier(() => {
    const node = chain();
    return { ...node, call: async (tx: { to: string; data: string }) => {
      if (tx.data.startsWith(pools.getFunction('getPool')!.selector)) throw makeError('HTTP 429', 'SERVER_ERROR', { request: 'x' } as never);
      return node.call(tx);
    } } as unknown as Provider;
  });
  await assert.rejects(busy.poolsOfPair(INK, WSPYX, USDG, ['uniswap-v3']), /429/);
});

test('verify: a pool id Uniswap V4 has no pool of belongs to another DEX', async () => {
  const v4 = dexContracts('uniswap-v4', INK)!;
  const reads = new Interface(['function poolKeys(bytes25) view returns (address,address,uint24,int24,address)', 'function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)']);
  const [calamari, unknown] = [`0x${'9a'.repeat(32)}`, `0x${'34'.repeat(32)}`];
  const node = {
    call: async ({ to, data }: { to: string; data: string }) => {
      const call = reads.parseTransaction({ data });
      if (call?.name === 'poolKeys' && to.toLowerCase() === v4.positionManager.toLowerCase()) return coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [ZeroAddress, ZeroAddress, 0, 0, ZeroAddress]);
      if (call?.name === 'getSlot0' && to.toLowerCase() === v4.stateView!.toLowerCase()) return coder.encode(['uint160', 'int24', 'uint24', 'uint24'], [call.args[0] === calamari ? 0n : 2n ** 96n, 0, 0, 0]);
      throw new Error(`unerwartet: ${to}`);
    },
    resolveName: async (name: string) => name,
  } as unknown as Provider;
  const verifier = new PoolVerifier(() => node);
  assert.equal((await verifier.verify(INK, calamari)).refused, 'anderer DEX');
  assert.equal((await verifier.verify(INK, unknown)).refused, 'Schlüssel unbekannt');
  // whoever may know the key hears what the source says of the pool; a key that is another pool's does not count
  const asked: unknown[][] = [];
  const wrong = pairKey(ZeroAddress, v4.stateView!, 500, 10, ZeroAddress);
  const helped = new PoolVerifier(() => node, async (...said) => (asked.push(said), wrong));
  assert.equal((await helped.verify(INK, unknown, [ZeroAddress, v4.stateView!], 1_798_387_239_000)).refused, 'Schlüssel unbekannt');
  assert.equal((await helped.verify(INK, calamari, undefined, 1)).refused, 'anderer DEX');
  assert.deepEqual(asked, [[INK, unknown, [ZeroAddress, v4.stateView!], 1_798_387_239_000]]);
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

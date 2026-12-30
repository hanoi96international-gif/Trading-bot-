import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface } from 'ethers';
import { COINBASE_CHAIN, COINBASE_LAST_NUMBER, coinbaseTokenAddress, coinbaseTokenNumber, newestCoinbaseNumber } from '../src/coinbase-tokens.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { classify } from '../src/pools.ts';
import { RWA_TOKENS } from '../src/rwa.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';

const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const USDC_ETHEREUM = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
/** "BLUECHIP", a B20 token of somebody else with a pool against NVDAc. */
const FOREIGN = '0xb200000000000000000000cfbdf64a8706a94a01';

test('tokens of Coinbase on Base are told by their address alone', () => {
  // read from the chain on 22.12.2026: the first one and the one of Verizon
  assert.equal(coinbaseTokenAddress(1), '0xb20000000000000000000078ee7ce2fe4908108c');
  assert.equal(coinbaseTokenAddress(566), '0xb200000000000000000000895a7e5d1acb8d29e3');
  assert.equal(coinbaseTokenNumber('0xB20000000000000000000078eE7ce2fE4908108C'), 1, 'Groß- und Kleinschreibung egal');
  assert.equal(coinbaseTokenNumber(coinbaseTokenAddress(COINBASE_LAST_NUMBER + 300)), COINBASE_LAST_NUMBER + 300, 'auch künftige');
  assert.equal(coinbaseTokenNumber(FOREIGN), undefined, 'derselbe Standard, ein anderer Herausgeber');
  assert.equal(coinbaseTokenNumber(USDC), undefined);
  assert.equal(coinbaseTokenNumber(undefined), undefined);
});

test('every token the app names as one of Coinbase has such an address, and no other token has one', () => {
  const listed = TOKEN_LIST[COINBASE_CHAIN]!.map(([address, symbol, , , , issuer]) => ({ address, symbol, coinbase: issuer === 'coinbase' }));
  const catalog = RWA_TOKENS.flatMap((token) =>
    token.chains.filter((chain) => chain.chainId === COINBASE_CHAIN).map((chain) => ({ address: chain.address, symbol: token.symbol, coinbase: token.issuer === 'coinbase' })),
  );
  assert.ok(listed.filter((token) => token.coinbase).length > 30 && catalog.filter((token) => token.coinbase).length >= 11);
  for (const { address, symbol, coinbase } of [...listed, ...catalog]) {
    assert.equal(coinbaseTokenNumber(address) !== undefined, coinbase, `${symbol} ${address}`);
  }
});

test('pools with a token of Coinbase the lists do not have yet are stock pools, those of a look-alike are not', () => {
  const unlisted = coinbaseTokenAddress(COINBASE_LAST_NUMBER + 1);
  assert.deepEqual(classify('NEWc-USDC', COINBASE_CHAIN, [unlisted, USDC]), { categories: ['stock'], kind: 'Aktie/Stable' });
  assert.deepEqual(classify('NEWc-USDC', COINBASE_CHAIN, [FOREIGN, USDC]), { categories: ['crypto'], kind: 'Stable/Andere' });
  assert.deepEqual(classify('NEWc-USDC', '1', [unlisted, USDC_ETHEREUM]), { categories: ['crypto'], kind: 'Stable/Andere' }, 'nur auf Base');
  // (the address of Base's USDC is nobody's on Ethereum)
  assert.deepEqual(classify('NEWc-USDC', '1', [unlisted, USDC]), { categories: ['crypto'], kind: 'Andere/Andere' });
});

/** Base with tokens up to `last` (without `gaps`): answers Multicall3's aggregate3 like the chain. */
function fakeBase(last: number, gaps: readonly number[] = []) {
  const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])']);
  const factory = new Interface(['function isB20Initialized(address token) view returns (bool)']);
  const calls: number[] = [];
  return {
    calls,
    call: async (to: string, data: string): Promise<string> => {
      assert.equal(to, MULTICALL3);
      const [asked] = multicall.decodeFunctionData('aggregate3', data) as unknown as [[string, boolean, string][]];
      calls.push(asked.length);
      return multicall.encodeFunctionResult('aggregate3', [
        asked.map(([target, , callData]) => {
          assert.equal(target.toLowerCase(), '0xb20f000000000000000000000000000000000000');
          const number = coinbaseTokenNumber(String(factory.decodeFunctionData('isB20Initialized', callData)[0]))!;
          return [true, factory.encodeFunctionResult('isB20Initialized', [number <= last && !gaps.includes(number)])];
        }),
      ]);
    },
  };
}

test('the newest number of Coinbase is read from the chain, over gaps and in several calls', async () => {
  const none = fakeBase(COINBASE_LAST_NUMBER);
  assert.equal(await newestCoinbaseNumber(none.call), COINBASE_LAST_NUMBER);
  assert.deepEqual(none.calls, [100], 'nichts Neues: ein Aufruf');
  const some = fakeBase(COINBASE_LAST_NUMBER + 130, [COINBASE_LAST_NUMBER + 1, COINBASE_LAST_NUMBER + 129]);
  assert.equal(await newestCoinbaseNumber(some.call), COINBASE_LAST_NUMBER + 130);
  assert.deepEqual(some.calls, [100, 100, 100]);
  // from a number an earlier search found
  const later = fakeBase(710);
  assert.equal(await newestCoinbaseNumber(later.call, 700), 710);
  // no Multicall3, or something else entirely: no answer to build on
  await assert.rejects(newestCoinbaseNumber(async () => '0x'), /antwortet nicht wie erwartet/);
});

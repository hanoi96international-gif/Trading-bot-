import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, type Provider } from 'ethers';
import { ERC20_ABI } from '../src/abis.ts';
import { approveCalls } from '../src/app/tx.ts';

const erc20 = new Interface(ERC20_ABI);
const TOKEN = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const OWNER = '0x1111111111111111111111111111111111111111';
const SPENDER = '0x2222222222222222222222222222222222222222';

/** A provider that knows one allowance; `refuse` makes a new allowance over a non-zero one revert (like USDT). */
function fakeProvider(allowance: bigint, refuse: 'usdt' | 'none' | 'offline' = 'none'): Provider {
  return {
    call: async () => AbiCoder.defaultAbiCoder().encode(['uint256'], [allowance]),
    estimateGas: async () => {
      if (refuse === 'usdt') throw Object.assign(new Error('execution reverted'), { code: 'CALL_EXCEPTION', data: '0x' });
      if (refuse === 'offline') throw Object.assign(new Error('timeout'), { code: 'TIMEOUT' });
      return 50_000n;
    },
  } as unknown as Provider;
}

const approveOf = (data: string) => erc20.decodeFunctionData('approve', data)[1] as bigint;

test('approveCalls: none if allowed, one for the amount, and 0 first for a token like USDT', async () => {
  assert.deepEqual(await approveCalls(fakeProvider(500n), OWNER, TOKEN, SPENDER, 500n), []);
  assert.deepEqual(await approveCalls(fakeProvider(0n), OWNER, TOKEN, SPENDER, 0n), []);
  const fresh = await approveCalls(fakeProvider(0n, 'usdt'), OWNER, TOKEN, SPENDER, 700n);
  assert.deepEqual(fresh.map(approveOf), [700n]);
  // a rest of an older allowance: a normal token takes the new one directly
  const normal = await approveCalls(fakeProvider(10n), OWNER, TOKEN, SPENDER, 700n);
  assert.deepEqual(normal.map(approveOf), [700n]);
  // USDT refuses it: set to 0 first
  const usdt = await approveCalls(fakeProvider(10n, 'usdt'), OWNER, TOKEN, SPENDER, 700n);
  assert.deepEqual(usdt.map(approveOf), [0n, 700n]);
  // no answer from the network is no refusal of the token
  await assert.rejects(approveCalls(fakeProvider(10n, 'offline'), OWNER, TOKEN, SPENDER, 700n));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, type Provider, getAddress } from 'ethers';
import { ApprovalNotes, UNLIMITED_FROM, approvalIn, knownSpenders, revokeCall, scanApprovals } from '../src/app/approvals.ts';
import { PERMIT2 } from '../src/dexes.ts';

const ME = '0x1111111111111111111111111111111111111111';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const PAGE = '0x3333333333333333333333333333333333333333';
const ROUTER = '0x2626664c2603336E57B271c5C0b26F421741e481';
const iface = new Interface([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function isApprovedForAll(address owner, address operator) view returns (bool)',
  'function approve(address spender, uint256 amount)',
  'function setApprovalForAll(address operator, bool approved)',
]);
const permit2 = new Interface(['function allowance(address,address,address) view returns (uint160,uint48,uint48)', 'function approve(address,address,uint160,uint48)']);
const coder = AbiCoder.defaultAbiCoder();

/** A node that answers eth_call from a list of approvals. */
function node(list: { token: string; spender: string; amount: bigint }[], inner: { token: string; spender: string; amount: bigint; until: number }[], nfts: string[] = [], dead = false): Provider {
  return {
    call: async (tx: { to: string; data: string }) => {
      if (dead) throw new Error('no answer');
      const selector = tx.data.slice(0, 10);
      if (selector === iface.getFunction('allowance')!.selector) {
        const [, spender] = iface.decodeFunctionData('allowance', tx.data);
        return coder.encode(['uint256'], [list.find((entry) => getAddress(entry.token) === getAddress(tx.to) && getAddress(entry.spender) === spender)?.amount ?? 0n]);
      }
      if (selector === permit2.getFunction('allowance')!.selector) {
        const [, token, spender] = permit2.decodeFunctionData('allowance', tx.data);
        const found = inner.find((entry) => getAddress(entry.token) === token && getAddress(entry.spender) === spender);
        return coder.encode(['uint160', 'uint48', 'uint48'], [found?.amount ?? 0n, found?.until ?? 0, 0]);
      }
      const [, operator] = iface.decodeFunctionData('isApprovedForAll', tx.data);
      return coder.encode(['bool'], [nfts.includes(`${getAddress(tx.to)}:${operator}`)]);
    },
    resolveName: async (name: string) => name,
  } as unknown as Provider;
}

test('the app knows the routers of its DEXes, Permit2 and the aggregators on a chain', () => {
  const names = knownSpenders('8453');
  assert.equal(names.get(PERMIT2), 'Permit2 (Uniswap)');
  assert.equal(names.get(ROUTER), 'Uniswap V3, Tausch');
  assert.ok([...names.values()].includes('KyberSwap') && [...names.values()].includes('Velora'));
});

test('the scan finds approvals of tokens, of Permit2 and of all positions; unlimited ones first, expired ones not', async () => {
  const now = Date.UTC(2026, 11, 22);
  const seconds = now / 1000;
  const manager = '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1';
  const provider = node(
    [
      { token: WETH, spender: ROUTER, amount: 5n },
      { token: USDC, spender: PAGE, amount: UNLIMITED_FROM * 2n - 1n },
    ],
    [
      { token: USDC, spender: ROUTER, amount: 7n, until: seconds + 100 },
      { token: WETH, spender: ROUTER, amount: 7n, until: seconds - 100 },
    ],
    [`${manager}:${PAGE}`],
  );
  const notes = [{ chainId: '8453', token: USDC, spender: PAGE, kind: 'token' as const, at: 1 }, { chainId: '1', token: WETH, spender: ROUTER, kind: 'token' as const, at: 1 }];
  const { list, failed } = await scanApprovals(provider, { chainId: '8453', owner: ME, tokens: [WETH], notes, extra: [PAGE] }, now);
  assert.equal(failed, 0);
  assert.deepEqual(
    list.map((entry) => [entry.kind, entry.token, entry.spender]),
    [
      ['positions', manager, PAGE],
      ['token', USDC, PAGE],
      ['token', WETH, ROUTER],
      ['permit2', USDC, ROUTER],
    ],
  );
  await assert.rejects(scanApprovals(node([], [], [], true), { chainId: '8453', owner: ME, tokens: [WETH] }, now), /no answer/);
});

test('a chain without Permit2 is still read in full', async () => {
  const { AbstractProvider, Network } = await import('ethers');
  // every address answers with nothing, like one without a contract; the token answers allowance()
  class Empty extends AbstractProvider {
    override async _detectNetwork() {
      return Network.from(8453);
    }
    override async _perform(request: { method: string; transaction?: { to?: string } }): Promise<any> {
      if (request.method === 'chainId') return 8453;
      if (request.method === 'call') return request.transaction!.to!.toLowerCase() === WETH.toLowerCase() ? `0x${'0'.repeat(63)}9` : '0x';
      throw new Error(request.method);
    }
  }
  const { list, asked, failed } = await scanApprovals(new Empty(Network.from(8453), { cacheTimeout: -1 }), { chainId: '8453', owner: ME, tokens: [WETH] });
  assert.ok(asked > list.length, 'auch Permit2 gefragt');
  assert.equal(failed, 0);
  assert.ok(list.length > 0 && list.every((entry) => entry.kind === 'token' && entry.amount === 9n));
});

test('revoking: 0 at the token, 0 at Permit2, false for all positions', () => {
  const token = revokeCall({ chainId: '8453', kind: 'token', token: USDC, spender: PAGE, amount: 1n });
  assert.deepEqual([token.to, ...iface.decodeFunctionData('approve', token.data)], [USDC, PAGE, 0n]);
  const inner = revokeCall({ chainId: '8453', kind: 'permit2', token: USDC, spender: PAGE, amount: 1n });
  assert.deepEqual([inner.to, ...permit2.decodeFunctionData('approve', inner.data)], [PERMIT2, USDC, PAGE, 0n, 0n]);
  const all = revokeCall({ chainId: '8453', kind: 'positions', token: WETH, spender: PAGE });
  assert.deepEqual([all.to, ...iface.decodeFunctionData('setApprovalForAll', all.data)], [WETH, PAGE, false]);
});

test('approvals given in the browser are recognised and kept once', () => {
  assert.deepEqual(approvalIn(USDC, iface.encodeFunctionData('approve', [PAGE, 1n])), { kind: 'token', token: USDC, spender: PAGE });
  assert.deepEqual(approvalIn(PERMIT2, permit2.encodeFunctionData('approve', [USDC, PAGE, 1n, 1])), { kind: 'permit2', token: USDC, spender: PAGE });
  assert.deepEqual(approvalIn(WETH, iface.encodeFunctionData('setApprovalForAll', [PAGE, true])), { kind: 'positions', token: WETH, spender: PAGE });
  assert.equal(approvalIn(WETH, iface.encodeFunctionData('setApprovalForAll', [PAGE, false])), undefined);
  // raised instead of set (increaseAllowance)
  assert.deepEqual(approvalIn(USDC, `0x39509351${PAGE.slice(2).toLowerCase().padStart(64, '0')}${'1'.padStart(64, '0')}`), { kind: 'token', token: USDC, spender: PAGE });
  assert.equal(approvalIn(WETH, '0x'), undefined);
  assert.equal(approvalIn(WETH, '0xa9059cbb'), undefined);
  const data = new Map<string, string>();
  const notes = new ApprovalNotes({ get: (key) => data.get(key), set: (key, value) => void data.set(key, value), remove: (key) => void data.delete(key) });
  notes.add({ chainId: '8453', token: USDC.toLowerCase(), spender: PAGE, kind: 'token', at: 1 });
  notes.add({ chainId: '8453', token: USDC, spender: PAGE, kind: 'token', at: 2 });
  notes.add({ chainId: '8453', token: 'kaputt', spender: PAGE, kind: 'token', at: 3 });
  assert.deepEqual(notes.list(), [{ chainId: '8453', token: USDC, spender: PAGE, kind: 'token', at: 2 }]);
});

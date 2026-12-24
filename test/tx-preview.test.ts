import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, id, zeroPadValue } from 'ethers';
import { newRights, onlyGives, previewTx } from '../src/app/tx-preview.ts';

const ME = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const OTHER = '0x000000000000000000000000000000000000dEaD';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const NFT = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D';
const coder = AbiCoder.defaultAbiCoder();
const topic = (address: string) => zeroPadValue(address, 32).toLowerCase();
const num = (value: bigint) => coder.encode(['uint256'], [value]);
const transfer = (token: string, from: string, to: string, amount: bigint) => ({ address: token.toLowerCase(), topics: [id('Transfer(address,address,uint256)'), topic(from), topic(to)], data: num(amount) });
const node = (call: object | Error, seen: unknown[] = []) => ({
  send: async (method: string, params: unknown[]) => {
    seen.push(method, params);
    if (call instanceof Error) throw call;
    return [{ calls: [call] }];
  },
});

test('preview: a swap gives one token and brings another, the coin included, passing amounts left out', async () => {
  const seen: unknown[] = [];
  const preview = await previewTx(
    node(
      {
        status: '0x1',
        logs: [
          transfer('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', ME, OTHER, 10n ** 17n),
          transfer(USDC, OTHER, ME, 300_000_000n),
          transfer(USDC, OTHER, USDC, 5n),
          // comes in and goes out again within the transaction
          transfer(WETH, OTHER, ME, 7n),
          transfer(WETH, ME, OTHER, 7n),
        ],
      },
      seen,
    ),
    { from: ME, to: OTHER, value: 10n ** 17n, data: '0x1234' },
  );
  assert.deepEqual(preview, { state: 'ok', changes: [{ delta: -(10n ** 17n) }, { token: USDC, delta: 300_000_000n }], nfts: [], rights: [] });
  assert.equal(onlyGives(preview), false);
  assert.equal(seen[0], 'eth_simulateV1');
  const [{ blockStateCalls }] = seen[1] as [{ blockStateCalls: { calls: { value: string }[] }[] }];
  assert.equal(blockStateCalls[0]!.calls[0]!.value, '0x16345785d8a0000', 'ohne führende Nullen');
});

test('preview: wrapping, NFTs, rights given away and taken back', async () => {
  const preview = await previewTx(
    node({
      status: '0x1',
      logs: [
        { address: WETH, topics: [id('Deposit(address,uint256)'), topic(ME)], data: num(5n) },
        { address: NFT, topics: [id('Transfer(address,address,uint256)'), topic(ME), topic(OTHER), num(42n)], data: '0x' },
        { address: NFT, topics: [id('TransferSingle(address,address,address,uint256,uint256)'), topic(OTHER), topic(OTHER), topic(ME)], data: coder.encode(['uint256', 'uint256'], [7n, 3n]) },
        { address: USDC, topics: [id('Approval(address,address,uint256)'), topic(ME), topic(OTHER)], data: num(2n ** 256n - 1n) },
        { address: WETH, topics: [id('Approval(address,address,uint256)'), topic(ME), topic(OTHER)], data: num(9n) },
        { address: WETH, topics: [id('Approval(address,address,uint256)'), topic(ME), topic(OTHER)], data: num(0n) },
        { address: NFT, topics: [id('ApprovalForAll(address,address,bool)'), topic(ME), topic(OTHER)], data: num(1n) },
        // the name of a known event with other data: not counted, no crash
        { address: USDC, topics: [id('Transfer(address,address,uint256)'), topic(ME), topic(OTHER)], data: '0x' },
      ],
    }),
    { from: ME, to: OTHER },
  );
  assert.ok(preview.state === 'ok');
  assert.deepEqual(preview.changes, [{ token: WETH, delta: 5n }]);
  assert.deepEqual(preview.nfts, [
    { contract: NFT, id: 42n, amount: 1n, incoming: false },
    { contract: NFT, id: 7n, amount: 3n, incoming: true },
  ]);
  assert.deepEqual(preview.rights, [{ token: USDC, spender: OTHER, amount: 2n ** 256n - 1n }, { token: NFT, spender: OTHER }]);
});

test('preview: what is left of an old allowance is no new right', async () => {
  const right = (token: string, amount?: bigint) => ({ token, spender: OTHER, ...(amount !== undefined ? { amount } : {}) });
  const before: Record<string, bigint | boolean | undefined> = { [USDC]: 100n, [WETH]: 5n, [NFT]: true };
  const read = async (entry: { token: string }) => before[entry.token];
  assert.deepEqual(await newRights([right(USDC, 40n), right(WETH, 9n), right(NFT)], read), [right(WETH, 9n)]);
  assert.deepEqual(await newRights([right(NFT)], async () => false), [right(NFT)]);
  // not readable: better one warning too many
  assert.deepEqual(await newRights([right(USDC, 1n)], async () => Promise.reject(new Error('Netz'))), [right(USDC, 1n)]);
});

test('preview: everything goes out and nothing comes back', async () => {
  const drained = await previewTx(node({ status: '0x1', logs: [transfer(USDC, ME, OTHER, 5n), transfer(WETH, ME, OTHER, 6n)] }), { from: ME, to: OTHER });
  assert.equal(onlyGives(drained), true);
});

test('preview: a failing transaction says why, a node without the method leaves it open', async () => {
  const data = new Interface(['error Error(string)']).encodeErrorResult('Error', ['Too little received']);
  assert.deepEqual(await previewTx(node({ status: '0x0', error: { message: 'execution reverted', data } }), { from: ME, to: OTHER }), { state: 'fails', reason: 'Too little received' });
  assert.deepEqual(await previewTx(node({ status: '0x0', error: { message: 'execution reverted' }, returnData: '0x' }), { from: ME, to: OTHER }), { state: 'fails', reason: undefined });
  assert.deepEqual(await previewTx(node(new Error('the method eth_simulateV1 does not exist')), { from: ME, to: OTHER }), { state: 'unknown' });
  assert.deepEqual(await previewTx(node(new Error('insufficient funds for transfer')), { from: ME, to: OTHER }), { state: 'fails', reason: 'Das Guthaben der Wallet reicht dafür nicht.' });
});

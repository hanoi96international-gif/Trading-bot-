// What is checked before an NFT leaves an EVM account (the transfers themselves run in the app test, on OpenZeppelin's contracts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { WalletHome } from '../src/app/wallet-home.ts';

const ME = '0x1111111111111111111111111111111111111111';
const NFT = '0x2222222222222222222222222222222222222222';
const TO = '0x3333333333333333333333333333333333333333';
const VAULT = '0x4444444444444444444444444444444444444444';
const abi = new Interface([
  'function ownerOf(uint256 id) view returns (address)',
  'function balanceOf(address owner, uint256 id) view returns (uint256)',
  'function safeTransferFrom(address from, address to, uint256 id)',
  'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
]);

function setup() {
  const state = { owner: ME, cards: 5n, gas: 90_000n, native: 10n ** 18n, silent: false };
  const answer = (method: string, params: any[]): unknown => {
    if (method === 'eth_chainId') return '0x2105';
    if (method === 'eth_blockNumber') return '0x10';
    if (method === 'eth_getBalance') return `0x${state.native.toString(16)}`;
    if (method === 'eth_getCode') return params[0].toLowerCase() === VAULT ? '0x60' : '0x';
    if (method === 'eth_maxPriorityFeePerGas') return '0x64';
    if (method === 'eth_getBlockByNumber') return { number: '0x10', hash: `0x${'1'.repeat(64)}`, parentHash: `0x${'2'.repeat(64)}`, timestamp: '0x10', nonce: '0x0000000000000000', difficulty: '0x0', gasLimit: '0x1c9c380', gasUsed: '0x0', miner: ME, extraData: '0x', baseFeePerGas: '0x3e8', transactions: [] };
    if (method === 'eth_estimateGas') {
      // a vault that does not know NFTs refuses them
      if (abi.parseTransaction({ data: params[0].data })!.args[1].toLowerCase() === VAULT) return new Error('execution reverted');
      return `0x${state.gas.toString(16)}`;
    }
    if (method !== 'eth_call') return '0x';
    const parsed = abi.parseTransaction({ data: params[0].data });
    if (!parsed) return '0x';
    return parsed.name === 'ownerOf' ? abi.encodeFunctionResult('ownerOf', [state.owner]) : abi.encodeFunctionResult('balanceOf', [state.cards]);
  };
  const post = async (_url: string, body: string) => {
    if (state.silent) throw new Error('timeout');
    const { id, method, params } = JSON.parse(body);
    const result = answer(method, params);
    return { status: 200, body: JSON.stringify(result instanceof Error ? { jsonrpc: '2.0', id, error: { code: 3, message: result.message, data: '0x' } } : { jsonrpc: '2.0', id, result }) };
  };
  const wallet = new WalletHome({ engine: () => ({ address: ME }) as never, settings: {} as never, contracts: {} as never, post: post as never });
  const provider = new PostRpcProvider('https://node.example', post, 8453n);
  Object.assign(wallet, { provider: () => provider });
  const one = { chainId: '8453', contract: NFT, id: '7', kind: '721' as const, title: 'Minka', to: TO };
  return { state, wallet, one, cards: { ...one, kind: '1155' as const, title: 'Karte', amount: '2' } };
}

test('Ein NFT senden: was unterschrieben wird und was davor dasteht', async () => {
  const { wallet, one, cards, state } = setup();
  const plan = await wallet.prepareNftSend(one);
  assert.deepEqual(abi.parseTransaction({ data: plan.data! })!.args.toArray(), [ME, TO, 7n]);
  assert.deepEqual([plan.token, plan.to, plan.amount, plan.gasLimit], [NFT, TO, 1n, 117_000n]);
  assert.deepEqual(plan.lines.slice(0, 3), ['Minka senden', `An: ${TO}`, 'Netzwerk: Base']);
  assert.match(plan.lines[3]!, /^Gas: weniger als 0,000001 ETH$/);
  assert.deepEqual(plan.warnings, []);
  const two = await wallet.prepareNftSend(cards);
  assert.deepEqual(abi.parseTransaction({ data: two.data! })!.args.toArray(), [ME, TO, 7n, 2n, '0x']);
  assert.equal(two.what, '2-mal Karte');
  // a contract that burns gas on purpose
  state.gas = 900_000n;
  assert.match((await wallet.prepareNftSend(one)).warnings.join(), /viel mehr Gas als üblich/);
});

test('Ein NFT senden: was nicht geht, sagt die App vorher', async () => {
  const { wallet, one, cards, state } = setup();
  await assert.rejects(wallet.prepareNftSend({ ...one, collection: 'Uniswap V3 Positions NFT-V1' }), /Liquiditätsposition/);
  await assert.rejects(wallet.prepareNftSend({ ...one, to: ME }), /eigene Adresse/);
  await assert.rejects(wallet.prepareNftSend({ ...one, to: NFT }), /Adresse des Tokens selbst|Adresse des NFTs selbst/);
  await assert.rejects(wallet.prepareNftSend({ ...one, to: '0x0000000000000000000000000000000000000000' }), /Null-Adresse/);
  await assert.rejects(wallet.prepareNftSend({ ...one, to: VAULT }), /nimmt dieses NFT nicht an/);
  await assert.rejects(wallet.prepareNftSend({ ...cards, amount: '6' }), /So viele hat das Konto nicht \(5\)/);
  await assert.rejects(wallet.prepareNftSend({ ...cards, amount: '1,5' }), /ganze Zahl/);
  state.native = 1n;
  await assert.rejects(wallet.prepareNftSend(one), /Zu wenig ETH für das Gas/);
  state.owner = TO;
  await assert.rejects(wallet.prepareNftSend(one), /nicht \(mehr\) in diesem Konto/);
  // no answer is not "gone"
  state.silent = true;
  await assert.rejects(wallet.prepareNftSend(one), (error: Error) => !/nicht \(mehr\)/.test(error.message));
});

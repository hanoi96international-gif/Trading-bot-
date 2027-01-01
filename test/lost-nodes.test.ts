// Ink, 1 January 2027: the gateway of the chain had lost its nodes and read everything at block 0, where no contract of the app
// exists. The bot took "no position manager there" for the truth and halted a position until the user tapped "Fortsetzen".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, Wallet } from 'ethers';
import { Engine, LogBuffer } from '../src/app/engine.ts';
import { PostRpcProvider, memoryStorage } from '../src/app/platform.ts';
import { DEFAULT_CONTRACTS, defaultSettings, newSlot } from '../src/app/settings.ts';
import { chainInfo } from '../src/chains.ts';
import { LaggingNodeError, isNoAnswer } from '../src/chain.ts';
import { dexContracts, isOwnManager } from '../src/dexes.ts';
import { farmedPositions } from '../src/masterchef.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { UniswapV4 } from '../src/uniswap-v4.ts';

const KEY = `0x${'22'.repeat(32)}`;
const INK = '57073';
/** The time of Ink's block 0, and what its own node (rpc-gel.inkonchain.com) says of the state there. */
const GENESIS = 0x6753162b;
const multicall = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)']);
const number = (value: bigint | number) => AbiCoder.defaultAbiCoder().encode(['uint256'], [value]);

/** All nodes read at block 0. `names`: the block the gateway names when asked (its nodes may be back by then). */
function lost(names: () => string) {
  return async (_url: string, body: string) => {
    const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: [{ data: string }] };
    const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', result, id }) });
    if (method === 'eth_chainId') return reply('0xdef1');
    if (method === 'eth_blockNumber') return reply(names());
    if (method === 'eth_getBlockByNumber') return reply({ number: names(), timestamp: `0x${GENESIS.toString(16)}` });
    if (method === 'eth_getBalance' || method === 'eth_getTransactionCount') return reply('0x0');
    if (method !== 'eth_call') return reply('0x');
    const batch = params[0].data.startsWith('0x82ad56cb') && (multicall.decodeFunctionData('aggregate3', params[0].data)[0] as [string, boolean, string][]);
    return reply(batch ? multicall.encodeFunctionResult('aggregate3', [batch.map(([to]) => [true, to.toLowerCase() === MULTICALL3.toLowerCase() ? number(GENESIS) : '0x'])]) : '0x');
  };
}

function engineWith(names: () => string, contracts: typeof DEFAULT_CONTRACTS = DEFAULT_CONTRACTS) {
  const settings = defaultSettings();
  settings.slots.push({ ...newSlot(INK, '7', 'uniswap-v3'), mode: 'automatisch' });
  const notes: string[] = [];
  const engine = new Engine(KEY, {
    platform: { storage: memoryStorage(), post: lost(names), notify: (title: string, text: string) => notes.push(`${title} ${text}`) },
    settings,
    contracts,
    log: new LogBuffer(memoryStorage() as never),
    sending: () => false,
  } as never);
  return { engine, notes };
}

test('a position is not halted by a node that reads at block 0, also if it names a block again a moment later', async () => {
  for (const [names, said] of [
    [() => '0x0', /nennt keinen Block/],
    [() => '0x3e4c764', /^Der Knoten von Ink ist gestört: Er zeigt einen alten Stand, in dem es den Uniswap V3-Position-Manager noch nicht gibt\. Es geht von selbst weiter/],
  ] as const) {
    const { engine, notes } = engineWith(names);
    for (let round = 0; round < 3; round++) await engine.refreshAll();
    const { slots, chains } = engine.status();
    assert.equal(slots[0]!.error, undefined, 'nicht angehalten');
    // (without a block the whole chain counts as silent and the position is not even looked at)
    assert.match(slots[0]!.lastError ?? chains[0]!.error ?? '', said);
    assert.deepEqual(notes.filter((note) => /angehalten/.test(note)), []);
    assert.equal(engine.status().ended.length, 0);
    // the search for the wallet's positions says that the chain did not answer, not that there are none
    const { found, failed } = await engine.findPositions('uniswap-v3');
    assert.deepEqual([found, failed.includes('Ink')], [[], true]);
    await engine.stop();
  }
});

test('on a test chain with contracts of its own a missing one is a wrong setting, as before: the position is halted', async () => {
  const { engine } = engineWith(() => '0x3e4c764', { ...DEFAULT_CONTRACTS, rewardToken: MULTICALL3 });
  await engine.refreshAll();
  assert.match(engine.status().slots[0]!.error ?? '', /^Auf Ink gibt es unter 0x\w+ keinen Uniswap V3-Position-Manager\. Stimmt die RPC-URL\?$/);
  await engine.stop();
});

test('the contracts the app names itself are there, whatever a node says; for others the answer counts', async () => {
  const provider = new PostRpcProvider('https://a.example', lost(() => '0x3e4c764'), 57073n, { retryPauseMs: 1 });
  const v4 = dexContracts('uniswap-v4', INK)!;
  const reader = () => new UniswapV4({ ...v4, stateView: v4.stateView! }, provider);
  await assert.rejects(reader().init('Ink'), (error) => error instanceof LaggingNodeError && isNoAnswer(error) && /Uniswap V4-Position-Manager/.test(error.message));
  assert.match((await reader().init())!, /^Unter 0x\w+ gibt es keinen Uniswap-V4-Position-Manager\. Stimmt die RPC-URL\?$/);
  const chef = dexContracts('pancake-v3', '56')!.masterChef!;
  const me = new Wallet(KEY).address;
  await assert.rejects(farmedPositions(chef, provider, me, 'BNB Chain'), (error) => isNoAnswer(error) && /MasterChef/.test(String(error)));
  assert.deepEqual(await farmedPositions(chef, provider, me), []);
  provider.destroy();

  const manager = dexContracts('uniswap-v3', INK)!.positionManager;
  assert.deepEqual(
    [isOwnManager('uniswap-v3', INK, manager.toLowerCase()), isOwnManager('uniswap-v3', '8453', manager), isOwnManager('uniswap-v3', INK, MULTICALL3), isOwnManager('uniswap-v3', '1337', manager)],
    [true, false, false, false],
  );
  assert.ok(chainInfo(INK));
});

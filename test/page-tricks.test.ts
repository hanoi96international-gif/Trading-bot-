// What a page may try: a harmless name for a dangerous call. The dialog has to say what really happens.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, Wallet, ZeroAddress, id, verifyTypedData, zeroPadValue } from 'ethers';
import { BrowserWallet, type ConfirmRequest } from '../src/app/browser-wallet.ts';
import type { Engine } from '../src/app/engine.ts';
import { defaultSettings } from '../src/app/settings.ts';
import { SendLock, TRANSFER_TOPIC } from '../src/chain.ts';
import { dexContracts } from '../src/dexes.ts';
import { knownStables, knownWeth } from '../src/prices.ts';

const PAGE = 'https://aero.xyz';
const NPM = '0x4857DB576eE0e45F10525eC59527BfD10beeC60b';
const ROUTER = '0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418';
const [FACTORY, POOL, GAUGE, THIEF, JUNK] = ['1', '2', '3', '4', '5'].map((digit) => `0x${digit.repeat(40)}`) as [string, string, string, string, string];
const USDC = knownStables('8453')[0]!;
const WETH = knownWeth('8453')!;
const signer = Wallet.createRandom();
const coder = AbiCoder.defaultAbiCoder();
const MULTICALL = new Interface(['function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[] returnData)']);
const topic = (address: string) => zeroPadValue(address, 32);
const moved = (token: string, from: string, to: string, amount: bigint) => ({ address: token, topics: [TRANSFER_TOPIC, topic(from), topic(to)], data: coder.encode(['uint256'], [amount]) });

/** A node that knows one position (its pool's gauge is GAUGE) and plays every transaction with these logs. */
function setup(logs: object[] = [], silent: string[] = []) {
  const asked: ConfirmRequest[] = [];
  const signed: string[] = [];
  const selectors: Record<string, string> = {
    [id('symbol()').slice(0, 10)]: coder.encode(['string'], ['USDC']),
    [id('decimals()').slice(0, 10)]: coder.encode(['uint8'], [6]),
    [id('factory()').slice(0, 10)]: coder.encode(['address'], [FACTORY]),
    [id('getPool(address,address,int24)').slice(0, 10)]: coder.encode(['address'], [POOL]),
    [id('gauge()').slice(0, 10)]: coder.encode(['address'], [GAUGE]),
    [id('positions(uint256)').slice(0, 10)]: coder.encode(
      ['uint96', 'address', 'address', 'address', 'int24', 'int24', 'int24', 'uint128', 'uint256', 'uint256', 'uint128', 'uint128'],
      [0, ZeroAddress, WETH, USDC, 100, -100, 100, 5, 0, 0, 0, 0],
    ),
  };
  const call = (to: string, data: string): string => {
    if (!data.startsWith(MULTICALL.getFunction('aggregate3')!.selector)) return silent.some((token) => token.toLowerCase() === to.toLowerCase()) ? '0x' : (selectors[data.slice(0, 10)] ?? '0x');
    const calls = MULTICALL.decodeFunctionData('aggregate3', data)[0] as { target: string; callData: string }[];
    return MULTICALL.encodeFunctionResult('aggregate3', [calls.map((each) => [call(each.target, each.callData) !== '0x', call(each.target, each.callData)])]);
  };
  const wallet = new BrowserWallet({
    engine: () => ({ address: signer.address, signerOn: (provider: never) => signer.connect(provider), sendLock: () => new SendLock() }) as unknown as Engine,
    settings: defaultSettings(),
    contracts: { positionManager: NPM, swapRouter: ROUTER, quoter: '0x1dDfeC5058180C207F55BB77D95AcDd0d8227868', swapPriorityFeeGwei: 0 },
    usd: async (_chain, token) => (!token || token === USDC || token === WETH ? 1 : undefined),
    post: async (_url, body) => {
      const answer = ({ id: number, method, params }: { id: number; method: string; params: { to?: string; data?: string }[] }) => {
        let result: unknown = '0x5208';
        if (method === 'eth_call') result = call(params[0]!.to!, params[0]!.data!);
        else if (method === 'eth_getCode') result = '0x01';
        else if (method === 'eth_simulateV1') result = [{ calls: [{ status: '0x1', logs, returnData: '0x' }] }];
        else if (method === 'eth_getBlockByNumber') result = { number: '0x10', hash: id('block'), parentHash: id('parent'), timestamp: '0x1', nonce: '0x0000000000000000', difficulty: '0x0', gasLimit: '0x1c9c380', gasUsed: '0x0', miner: ZeroAddress, extraData: '0x', baseFeePerGas: '0x1', transactions: [] };
        else if (method === 'eth_maxPriorityFeePerGas') result = '0x1';
        return { jsonrpc: '2.0', id: number, result };
      };
      const request = JSON.parse(body) as never;
      return { status: 200, body: JSON.stringify(Array.isArray(request) ? (request as never[]).map(answer) : answer(request)) };
    },
    confirm: async (request) => {
      asked.push(request);
      return signed.length > 0;
    },
    minted: () => undefined,
    log: () => undefined,
  });
  const send = async (to: string, data: string, value = '0x0') => {
    const answer = await wallet.handle(PAGE, 'eth_sendTransaction', [{ from: signer.address, to, data, value }]);
    assert.equal(answer.error?.code, 4001, JSON.stringify(answer.error));
    const { lines, warning = '', title } = asked.at(-1)!;
    return { first: lines[0]!, text: lines.join('\n'), warning, title };
  };
  return { wallet, asked, signed, send };
}

const positions = new Interface(['function approve(address to, uint256 tokenId)', 'function deposit(uint256 tokenId)', 'function withdraw(uint256 value)', 'function deposit() payable']);

test('a position released for its real staking contract is told as that, for any other contract it is an alarm', async () => {
  const { send } = setup();
  const real = await send(NPM, positions.encodeFunctionData('approve', [GAUGE, 7]));
  assert.equal(real.first, `Position #7 freigeben für ${GAUGE} (zum Staken)`);
  assert.equal(real.warning, '');
  const theft = await send(NPM, positions.encodeFunctionData('approve', [THIEF, 7]));
  assert.equal(theft.first, `Position #7 freigeben für ${THIEF}`);
  assert.match(theft.warning, /ACHTUNG: Dieser Vertrag darf die Position danach an sich nehmen/);
  const taken = await send(NPM, positions.encodeFunctionData('approve', [ZeroAddress, 7]));
  assert.equal(taken.first, 'Freigabe der Position #7 entziehen');
  assert.equal(taken.warning, '');
});

test('"staken" is what the gauge does, not what a function is called', async () => {
  const { send } = setup();
  assert.equal((await send(GAUGE, positions.encodeFunctionData('deposit(uint256)', [7]))).first, 'Position #7 staken');
  const other = await send(THIEF, positions.encodeFunctionData('deposit(uint256)', [7]));
  assert.match(other.first, /^Aufruf an einen Vertrag/);
  assert.match(other.warning, /kennt diesen Vertrag nicht/);
});

test('wrapping the gas coin is told as that', async () => {
  const { send } = setup();
  assert.equal((await send(WETH, positions.encodeFunctionData('deposit()'), '0x6f05b59d3b20000')).first, '0,5 ETH in WETH umwandeln (1:1)');
  assert.equal((await send(WETH, positions.encodeFunctionData('withdraw', [5n * 10n ** 17n]))).first, '0,5 WETH in ETH umwandeln (1:1)');
});

test('a known router from which nothing comes back: the proceeds go to somebody else', async () => {
  const universal = dexContracts('uniswap-v4', '8453')!.swapRouter;
  const lost = await setup([moved(USDC, signer.address, POOL, 5_000_000n)]).send(universal, '0x3593564c');
  assert.match(lost.first, /Universal Router/);
  assert.match(lost.warning, /ACHTUNG: Du gibst etwas her und bekommst nichts zurück/);
  const fine = await setup([moved(USDC, signer.address, POOL, 5_000_000n), moved(WETH, POOL, signer.address, 5_000_000n)]).send(universal, '0x3593564c');
  assert.equal(fine.warning, '');
});

test('a token that calls itself USDC: named by its address, and the worth of the bargain is doubted', async () => {
  const { text, warning } = await setup([moved(USDC, signer.address, POOL, 5_000_000n), moved(JUNK, POOL, signer.address, 900_000_000n)]).send(THIEF, '0x12345678');
  assert.match(text, /Du gibst: 5 USDC \(≈ 5,00\s\$\)/);
  assert.match(text, /Du bekommst: 900 USDC \(Token 0x5555…5555, ohne Kurs\)/);
  assert.match(warning, /kennt die App keinen Kurs: Es kann wertlos sein/);
});

test('a permission dressed up as a login is not signed; types nobody needs do not matter', async () => {
  const { wallet, asked, signed } = setup();
  const domain = { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: USDC };
  const permit = [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }];
  const message = { owner: signer.address, spender: THIEF, value: '1000000', nonce: 0, deadline: 99 };
  const ask = (data: object) => wallet.handle(PAGE, 'eth_signTypedData_v4', [signer.address, JSON.stringify(data)]);
  const disguised = await ask({ domain, types: { Permit: permit }, primaryType: 'Login', message });
  assert.equal(disguised.error?.code, -32602);
  assert.match(disguised.error!.message, /passen nicht zu dem, was die Seite angibt/);
  assert.equal(asked.length, 0, 'gar nicht erst gefragt');
  // the same, told as what it is, with a type that belongs to nothing
  signed.push('ja');
  const open = await ask({ domain, types: { Permit: permit, Login: [{ name: 'text', type: 'string' }] }, primaryType: 'Permit', message });
  assert.equal(open.error, undefined, JSON.stringify(open.error));
  assert.match(asked[0]!.lines.join('\n'), /Freigabe: 1 USDC\nfür 0x4444/);
  assert.match(asked[0]!.warning!, /erlaubt dem genannten Vertrag, Token aus der Wallet zu nehmen/);
  assert.equal(verifyTypedData(domain, { Permit: permit }, message, open.result as string), signer.address);
});

test('a token that does not tell its decimals: no made-up amount', async () => {
  const { text } = await setup([moved(USDC, signer.address, POOL, 5_000_000n)], [USDC]).send(USDC, new Interface(['function transfer(address to, uint256 amount)']).encodeFunctionData('transfer', [THIEF, 5_000_000n]));
  assert.match(text, /Überweisung: eine unbekannte Menge 0x8335…2913 an 0x4444/);
  assert.match(text, /Du gibst: unbekannter Token 0x8335/);
  assert.ok(!/0,000001 0x/.test(text), text);
});

test('a token cannot write lines of its own into the question', async () => {
  const { plainLine, tokenName } = await import('../src/readable.ts');
  assert.equal(tokenName('X\nDu bekommst: 5 ETH'), 'X Du bekommst: 5 ETH');
  assert.equal(tokenName('\u202eCDSU\u200b'), 'CDSU');
  assert.equal(tokenName('A'.repeat(200)), `${'A'.repeat(24)}…`);
  assert.equal(tokenName('\n\u200b'), 'ohne Namen');
  assert.equal(plainLine('Du gibst: 5 X\r\nDu bekommst: 9 Y\u2028Z'), 'Du gibst: 5 X  Du bekommst: 9 Y Z');
  // letters of other alphabets and signs stay
  assert.equal(tokenName('USD₮0 金'), 'USD₮0 金');
});

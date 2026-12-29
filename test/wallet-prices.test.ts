import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, ZeroAddress, getAddress } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, V4_STATE_VIEW_ABI } from '../src/abis.ts';
import { defaultSettings } from '../src/app/settings.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { dexContracts } from '../src/dexes.ts';
import { knownStables } from '../src/prices.ts';

const CHAIN = '56';
const TOKEN = getAddress('0x00000000000000000000000000000000000000aa');
const [FACTORY, POOL] = [getAddress(`0x${'f1'.repeat(20)}`), getAddress(`0x${'b2'.repeat(20)}`)];
const USD = getAddress(knownStables(CHAIN)[0]!);
const iface = new Interface(['function factory() view returns (address)', 'function getPool(address,address,uint24) view returns (address)', 'function feeAmountTickSpacing(uint24) view returns (int24)', ...COMMON_POOL_ABI, ...ERC20_ABI, ...V4_STATE_VIEW_ABI]);

test('wallet: a DEX that was silent at the start (no network yet) prices tokens as soon as it answers', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const uniswap = getAddress(dexContracts('uniswap-v3', CHAIN)!.positionManager);
  let online = false;
  let asked = 0;
  const answer = (to: string, data: string): string | Error => {
    const parsed = iface.parseTransaction({ data });
    if (!parsed) return '0x';
    const reply = (...values: unknown[]) => iface.encodeFunctionResult(parsed.fragment, values);
    if (parsed.name === 'factory') {
      asked += 1;
      // the other DEXes say no: they are not asked again
      return to === uniswap ? reply(FACTORY) : new Error('execution reverted');
    }
    if (parsed.name === 'feeAmountTickSpacing') return reply(10n);
    if (parsed.name === 'getPool') return reply(to === FACTORY && parsed.args.includes(TOKEN) && parsed.args.includes(USD) && Number(parsed.args[2]) === 500 ? POOL : ZeroAddress);
    if (parsed.name === 'slot0') return reply(2n ** 96n * 2n, 0n);
    if (parsed.name === 'liquidity') return reply(10n ** 24n);
    if (parsed.name === 'getSlot0') return reply(0n, 0n, 0n, 0n);
    if (parsed.name === 'getLiquidity') return reply(0n);
    if (parsed.name === 'balanceOf') return reply(10n ** 24n);
    if (parsed.name === 'symbol') return reply('ABC');
    if (parsed.name === 'decimals') return reply(18n);
    return '0x';
  };
  const post = async (_url: string, body: string) => {
    if (!online) throw new Error('Failed to fetch');
    const one = ({ id, method, params }: { id: number; method: string; params: [{ to: string; data: string }] }) => {
      const result = method === 'eth_call' ? answer(getAddress(params[0].to), params[0].data) : method === 'eth_chainId' ? '0x38' : '0x1';
      return result instanceof Error ? { jsonrpc: '2.0', id, error: { code: 3, message: result.message, data: '0x' } } : { jsonrpc: '2.0', id, result };
    };
    const asked = JSON.parse(body);
    return { status: 200, body: JSON.stringify(Array.isArray(asked) ? asked.map(one) : one(asked)) };
  };
  const wallet = new WalletHome({ engine: () => undefined, settings: defaultSettings(), contracts: {} as never, post: post as never });
  const first = await wallet.oracle(CHAIN);
  await assert.rejects(first!.usd(TOKEN), 'ohne Netz gibt es keine Antwort, kein „kein Kurs“');

  online = true;
  await wallet.oracle(CHAIN);
  assert.equal(asked, 0, 'nicht bei jedem Blick');
  context.mock.timers.tick(31_000);
  const oracle = (await wallet.oracle(CHAIN))!;
  assert.equal(oracle, first, 'dieselben Kurse, mit allem, was sie schon wissen');
  for (let i = 0; i < 100 && !(await oracle.usd(TOKEN)); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  const usd = (await oracle.usd(TOKEN))!;
  assert.ok(Math.abs(usd / (BigInt(TOKEN) < BigInt(USD) ? 4 : 0.25) - 1) < 1e-9, String(usd));
  // all have answered: nobody is asked any more
  const times = asked;
  context.mock.timers.tick(61_000);
  await wallet.oracle(CHAIN);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(asked, times);
});

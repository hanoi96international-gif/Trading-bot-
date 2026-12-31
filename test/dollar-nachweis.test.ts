// What proves that a coin is a dollar (scripts/dollar-nachweis.ts): a list kept in public that names its contract, or a
// proof by hand. Never its name, never a comment in a program, never what the market pays for it today.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAINS } from '../src/chains.ts';
import { type DollarSources, LLAMA_CHAINS, alike, dollarProofs, isGivenUp, listContracts, llamaCoins, offDollar, programContracts, robbedBridges, wasRobbed } from '../scripts/dollar-nachweis.ts';
import { HAND_DOLLARS, NOT_DOLLARS } from '../scripts/waehrungen-hand.ts';

const at = (n: number): string => `0x${n.toString(16).padStart(39, '0')}a`;

test('DefiLlama\'s list of coins is read as text, nothing of it runs', () => {
  const coins = Array.from({ length: 101 }, (_, n) => `{ id: "${n}", symbol: "C${n}", address: "base:${at(n)}", pegType: "peggedUSD", yieldBearing: ${n === 7} }`);
  const list = llamaCoins(`import x from 'y';\nconst few = [1, 2];\nexport default [\n${coins.join(',\n')},\n // { id: "999", symbol: "DEAD" },\n run() ] as Coin[];`);
  assert.deepEqual([list.length, list[7]!.symbol, list[7]!.yieldBearing, list[8]!.yieldBearing], [101, 'C7', true, false]);
  assert.throws(() => llamaCoins('export default [1, 2, 3];'), /keine Liste/);
});

test('of an entry count the coin itself and its copies, not the wallets it names', () => {
  assert.deepEqual(listContracts({ address: at(1) }), [{ chain: 'ethereum', address: at(1) }]);
  assert.deepEqual(listContracts({}), []);
  const chains = { base: { issued: [at(2)], unreleased: [at(8)], bridgeOnETH: [at(9)] }, avax: { bridgedFromETH: [at(3), undefined], bridge: 'multichain' } };
  assert.deepEqual(listContracts({ address: `polygon:${at(1)}`, chainConfig: { chains } }), [
    { chain: 'polygon', address: at(1) },
    { chain: 'base', address: at(2) },
    { chain: 'avax', address: at(3), bridge: 'multichain' },
  ]);
});

test('of a program counts what it counts itself, never what its comments name', () => {
  const found = programContracts(`
    const COIN = "${at(1)}"; // the coin
    // Base (${at(7)}) is counted by what lies behind it: most of it lost its backing
    const chainContracts: ChainContracts = {
      ethereum: { issued: [COIN], reserves: ["${at(8)}"] },
      base: { bridgedFromETH: ["${at(2)}" /* , "${at(7)}" */], bridge: "base" },
      // arbitrum: { bridgedFromETH: ["${at(7)}"] },
    };
    const adapter = { ...addChainExports(chainContracts), solana: { issued: solanaMintedOrBridged(["9ck"]) } };
    export const config = { sourceChain: "ethereum", tokens: [{ chain: "ink", address: "${at(4)}", decimals: 6 }] };`);
  assert.deepEqual(found, [
    { chain: 'ethereum', address: at(1) },
    { chain: 'base', address: at(2), bridge: 'base' },
    { chain: 'solana', address: '9ck' },
    { chain: 'ink', address: at(4) },
  ]);
});

const robbed = robbedBridges(
  `export const HACKED_BRIDGES: HackedBridge[] = [{ bridge: "multichain", cutoff: 1688601600, reason: "drained" }];`,
  `export default { "${at(14).toUpperCase().replace('0X', '0x')}": { bridge: "multichain", sourceChain: formatted.eth }, "${at(15)}": { bridge: "axelar" } } as BridgeMapping;`,
);

test('copies from a bridge that was robbed are worth nothing, whatever they are called', () => {
  assert.deepEqual([[...robbed.bridges], [...robbed.contracts]], [['multichain'], [at(14)]]);
  assert.ok(wasRobbed({ address: at(14).toUpperCase().replace('0X', '0x') }, robbed) && wasRobbed({ address: at(1), bridge: 'multichain' }, robbed));
  assert.ok(!wasRobbed({ address: at(15) }, robbed) && !wasRobbed({ address: at(1), bridge: 'axelar' }, robbed));
  assert.throws(() => robbedBridges('export const X = [];', 'export default {};'), /keine ausgeraubten Brücken/);
});

test('a dollar is what a public list names, a copy of it, or what was proven by hand; nothing else', () => {
  const usdc = { symbol: 'USDC', pegType: 'peggedUSD', address: at(1), chainConfig: { chains: { base: { issued: [at(2)] }, kava: { bridgedFromETH: [at(5)] } } } };
  const sources: DollarSources = {
    coins: [
      usdc,
      { symbol: 'USD3', pegType: 'peggedUSD', address: at(10), yieldBearing: true },
      { symbol: 'FEI', pegType: 'peggedUSD', address: at(11), deadUrl: true },
      { symbol: 'GONE', pegType: 'peggedUSD', address: at(16), deadFrom: '2026-06-23' },
      { symbol: 'EURC', pegType: 'peggedEUR', address: at(12) },
    ],
    programsOf: (coin) => (coin === usdc ? [{ chain: 'avax', address: at(3) }, { chain: 'avax', address: at(13), bridge: 'multichain' }, { chain: 'avax', address: at(14) }] : []),
    robbed,
    superchain: [
      { chainId: 1, address: at(1), symbol: 'USDC', extensions: { opTokenId: 'USDC' } },
      { chainId: 10, address: at(20).toUpperCase().replace('0X', '0x'), symbol: 'USDC', extensions: { opTokenId: 'USDC' } },
      { chainId: 10, address: at(21), symbol: 'XUSD', extensions: { opTokenId: 'XUSD' } },
      { chainId: 10, address: at(22), symbol: 'USDC' },
    ],
    hand: { [`1:${at(11)}`]: 'FEI: von Hand', [`43114:${at(14)}`]: 'von Hand, aber ausgeraubt' },
    isMain: (chainId, address) => chainId === '5042' && address === at(30),
  };
  const proofOf = dollarProofs(sources);
  assert.equal(proofOf('1', at(1)), 'DefiLlama: USDC');
  assert.equal(proofOf('8453', at(2).toUpperCase().replace('0X', '0x')), 'DefiLlama: USDC');
  assert.equal(proofOf('43114', at(3)), 'DefiLlama: USDC', 'aus dem Programm');
  assert.equal(proofOf('10', at(20)), 'Superchain-Liste: USDC');
  assert.equal(proofOf('1', at(11)), 'FEI: von Hand');
  assert.equal(proofOf('5042', at(30)), 'fest in der App');
  // the same address on another chain is its maker's, the same coin only if it is called like it
  assert.equal(proofOf('42161', at(5), 'axlUSDC', 'Axelar Wrapped USDC'), 'DefiLlama: USDC (dieselbe Adresse auf kava)');
  assert.equal(proofOf('42161', at(5), 'PEPE', 'Pepe'), undefined);
  assert.equal(proofOf('42161', at(5)), undefined);
  // (in turn: earns interest, given up twice, another currency, robbed three times, no group, a group nobody proves, a name)
  for (const [chainId, address, symbol] of [['1', at(10), 'USD3'], ['1', at(16), 'GONE'], ['1', at(12), 'EURC'], ['43114', at(13), 'USDC'], ['43114', at(14), 'USDC'], ['56', at(14), 'USDC'], ['10', at(22), 'USDC'], ['10', at(21), 'XUSD'], ['1', at(99), 'USDC']] as const)
    assert.equal(proofOf(chainId, address, symbol), undefined, `${symbol} ${address}`);
  assert.equal(dollarProofs({ ...sources, hand: {} })('1', at(11), 'FEI'), undefined, 'aufgegeben und nicht von Hand belegt');
  assert.ok(isGivenUp({ delisted: true }) && !isGivenUp(usdc));
});

test('names as two lists write them', () => {
  assert.ok(alike('USD₮0', 'USDT0') && alike('axlUSDC', 'USDC') && alike('WETH', 'ETH'));
  assert.ok(!alike('USDC', 'USDT') && !alike('', 'USDC') && !alike('₿', 'USDC'));
});

test('the market only speaks against a dollar, and only with enough money behind its price', () => {
  // as measured on 31.12.2026: price, money behind it
  assert.equal(offDollar(0.9619, 3_515_706), 'below', 'alUSD auf Ethereum');
  assert.equal(offDollar(0.9382, 4_780), 'below', 'FUSD auf Arbitrum');
  assert.equal(offDollar(1.13, 82_789), 'above', 'hyUSD wächst mit Zinsen');
  for (const [usd, from, name] of [[0.9835, 823_382, 'alUSD auf OP Mainnet'], [1.0273, 12_920_792, 'LUSD'], [0.9826, 25_981, 'DOLA auf OP Mainnet'], [0.9859, 19_976, 'MUSD'], [0.9612, 1_751, 'USDe auf Ink: zu wenig Geld'], [0.5, 100, 'ein leerer Pool'], [0.96, 5_000, 'bis 25.000 $ sind 5 % erlaubt']] as const)
    assert.equal(offDollar(usd, from), undefined, name);
});

test('the proofs by hand: on chains of the app, with a reason, and none of what only bears the name', () => {
  const chains = new Set(CHAINS.map(({ id }) => id));
  for (const id of Object.values(LLAMA_CHAINS)) assert.ok(id === 'solana' || chains.has(id), id);
  for (const { id, name } of CHAINS) assert.ok(Object.values(LLAMA_CHAINS).includes(id), `${name} fehlt in LLAMA_CHAINS`);
  assert.ok(Object.keys(HAND_DOLLARS).length > 5);
  for (const [key, why] of Object.entries(HAND_DOLLARS)) {
    const [chainId, address] = key.split(':') as [string, string];
    assert.ok(chains.has(chainId) && /^0x[0-9a-f]{40}$/.test(address), key);
    assert.ok(why.length > 15 && !NOT_DOLLARS[key], key);
  }
});

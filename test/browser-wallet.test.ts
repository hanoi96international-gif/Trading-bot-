import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Wallet, toBeHex, verifyMessage, verifyTypedData, zeroPadValue } from 'ethers';
import { AGENT_TYPES, L1_DOMAIN, actionHash, bigBlocksAction } from '../src/hypercore.ts';
import { TRANSFER_TOPIC } from '../src/chain.ts';
import { DEXES } from '../src/dexes.ts';
import {
  BrowserWallet,
  type ConfirmRequest,
  GAUGE_DEPOSIT_TOPIC,
  isAeroOrigin,
  isWalletOrigin,
  mintedPositions,
} from '../src/app/browser-wallet.ts';
import type { Engine } from '../src/app/engine.ts';
import { defaultSettings } from '../src/app/settings.ts';

const NPM = '0x4857DB576eE0e45F10525eC59527BfD10beeC60b';
const CONTRACTS = {
  positionManager: NPM,
  swapRouter: '0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418',
  quoter: '0x1dDfeC5058180C207F55BB77D95AcDd0d8227868',
  swapPriorityFeeGwei: 0,
};
const AERO = 'https://aero.xyz';
const signer = Wallet.createRandom();

function setup(options: { engine?: boolean; confirm?: boolean } = {}) {
  const posts: { url: string; body: string }[] = [];
  const asked: ConfirmRequest[] = [];
  const engine = { address: signer.address, signerOn: (provider: never) => signer.connect(provider) } as unknown as Engine;
  const wallet = new BrowserWallet({
    engine: () => (options.engine === false ? undefined : engine),
    settings: defaultSettings(),
    contracts: CONTRACTS,
    post: async (url, body) => {
      posts.push({ url, body });
      const request = JSON.parse(body) as { id: number; method: string };
      if (request.method === 'eth_call') {
        return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: 3, message: 'execution reverted', data: '0x08c379a0' } }) };
      }
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: request.id, result: '0x10' }) };
    },
    confirm: async (request) => {
      asked.push(request);
      return options.confirm ?? true;
    },
    minted: () => undefined,
    log: () => undefined,
  });
  return { wallet, posts, asked };
}

test('only aero.xyz and its subdomains over https get the wallet', async () => {
  assert.equal(isAeroOrigin('https://aero.xyz'), true);
  assert.equal(isAeroOrigin('https://app.aero.xyz'), true);
  assert.equal(isAeroOrigin('http://aero.xyz'), false);
  assert.equal(isAeroOrigin('https://aero.xyz.evil.com'), false);
  assert.equal(isAeroOrigin('https://notaero.xyz'), false);
  assert.equal(isAeroOrigin('null'), false);
  const { wallet } = setup();
  const answer = await wallet.handle('https://evil.example', 'eth_requestAccounts', []);
  assert.equal(answer.error?.code, 4100);
  assert.equal(answer.result, undefined);
});

test('the site list of the browser bar (BrowserPane.java) has only sites with the wallet, and every DEX', async () => {
  const java = readFileSync(new URL('../android/app/src/main/java/de/aerobot/rebalancer/BrowserPane.java', import.meta.url), 'utf8');
  const list = java.slice(java.indexOf('SITES = {'), java.indexOf('};', java.indexOf('SITES = {')));
  const urls = [...list.matchAll(/"(https:[^"]+)"/g)].map((match) => match[1]!);
  assert.ok(urls.length >= 11, list);
  for (const url of urls) assert.equal(isWalletOrigin(new URL(url).origin), true, url);
  for (const dex of Object.values(DEXES)) assert.ok(urls.some((url) => new URL(url).origin === new URL(dex.url).origin), dex.name);
});

test('accounts: the wallet of the app, none before it is set up', async () => {
  const { wallet } = setup();
  assert.deepEqual((await wallet.handle(AERO, 'eth_requestAccounts', [])).result, [signer.address]);
  assert.deepEqual((await wallet.handle(AERO, 'eth_accounts', [])).result, [signer.address]);
  const empty = setup({ engine: false }).wallet;
  assert.deepEqual((await empty.handle(AERO, 'eth_accounts', [])).result, []);
  assert.equal((await empty.handle(AERO, 'eth_requestAccounts', [])).error?.code, 4100);
});

test('chain switch: known app chains only, with chainChanged', async () => {
  const { wallet } = setup();
  assert.equal((await wallet.handle(AERO, 'eth_chainId', [])).result, '0x2105');
  const robinhood = await wallet.handle(AERO, 'wallet_switchEthereumChain', [{ chainId: '0x1237' }]);
  assert.equal(robinhood.error, undefined);
  assert.deepEqual(robinhood.events, [{ event: 'chainChanged', data: '0x1237' }]);
  assert.equal((await wallet.handle(AERO, 'eth_chainId', [])).result, '0x1237');
  assert.equal((await wallet.handle(AERO, 'net_version', [])).result, '4663');
  // the same chain again: no event
  assert.equal((await wallet.handle(AERO, 'wallet_switchEthereumChain', [{ chainId: '0x1237' }])).events, undefined);
  assert.equal((await wallet.handle(AERO, 'wallet_switchEthereumChain', [{ chainId: '0xfa' }])).error?.code, 4902);
  assert.equal((await wallet.handle(AERO, 'wallet_switchEthereumChain', [{}])).error?.code, -32602);
  assert.equal(wallet.currentChainId, '4663');
});

test('methods that could sign blindly are refused', async () => {
  const { wallet, asked } = setup();
  for (const method of ['eth_sign', 'eth_signTransaction', 'eth_sendRawTransaction', 'eth_signTypedData', 'wallet_sendCalls', 'foo_bar']) {
    assert.equal((await wallet.handle(AERO, method, [])).error?.code, 4200, method);
  }
  assert.equal(asked.length, 0);
});

test('reading goes to the RPC of the current chain; its errors come back as they are', async () => {
  const { wallet, posts } = setup();
  assert.equal((await wallet.handle(AERO, 'eth_blockNumber', [])).result, '0x10');
  assert.equal(posts[0]!.url, 'https://mainnet.base.org');
  await wallet.handle(AERO, 'wallet_switchEthereumChain', [{ chainId: '0x1' }]);
  await wallet.handle(AERO, 'eth_getBalance', [signer.address, 'latest']);
  assert.notEqual(posts[1]!.url, 'https://mainnet.base.org');
  assert.equal(JSON.parse(posts[1]!.body).method, 'eth_getBalance');
  const reverted = await wallet.handle(AERO, 'eth_call', [{ to: NPM, data: '0x' }, 'latest']);
  assert.deepEqual(reverted.error, { code: 3, message: 'execution reverted', data: '0x08c379a0' });
});

test('personal_sign: only after the OK, only for the own address, sign-in for other sites flagged', async () => {
  const message = 'aero.xyz wants you to sign in with your Ethereum account:\n' + signer.address;
  const refused = setup({ confirm: false });
  assert.equal((await refused.wallet.handle(AERO, 'personal_sign', [message, signer.address])).error?.code, 4001);

  const { wallet, asked } = setup();
  const answer = await wallet.handle(AERO, 'personal_sign', [message, signer.address]);
  assert.equal(verifyMessage(message, answer.result as string), signer.address);
  assert.equal(asked[0]!.warning, undefined);
  // parameters the other way round
  const swapped = await wallet.handle(AERO, 'personal_sign', [signer.address, message]);
  assert.equal(verifyMessage(message, swapped.result as string), signer.address);

  const other = 'evil.example wants you to sign in with your Ethereum account:\n' + signer.address;
  await wallet.handle(AERO, 'personal_sign', [other, signer.address]);
  assert.match(asked.at(-1)!.warning ?? '', /anderen Seite/);

  const foreign = Wallet.createRandom().address;
  assert.equal((await wallet.handle(AERO, 'personal_sign', [message, foreign])).error?.code, 4100);
});

test('new positions: minted to the wallet, passed on to it or staked for it in one transaction', () => {
  const topic = (value: bigint | string) => zeroPadValue(toBeHex(BigInt(value)), 32);
  const other = Wallet.createRandom().address;
  const logs = [
    { address: NPM.toLowerCase(), topics: [TRANSFER_TOPIC, topic(0n), topic(signer.address), topic(77n)] },
    // to another address
    { address: NPM, topics: [TRANSFER_TOPIC, topic(0n), topic(other), topic(78n)] },
    // not a mint
    { address: NPM, topics: [TRANSFER_TOPIC, topic(other), topic(signer.address), topic(79n)] },
    // ERC20 transfer (3 topics) and another contract
    { address: NPM, topics: [TRANSFER_TOPIC, topic(0n), topic(signer.address)] },
    { address: other, topics: [TRANSFER_TOPIC, topic(0n), topic(signer.address), topic(80n)] },
  ];
  assert.deepEqual(mintedPositions(logs, NPM, signer.address), ['77']);

  // aero.xyz "deposit and stake" through a helper: minted to the helper, staked for the wallet in the gauge
  const helper = Wallet.createRandom().address;
  const gauge = Wallet.createRandom().address;
  const zapLogs = [
    { address: NPM, topics: [TRANSFER_TOPIC, topic(0n), topic(helper), topic(81n)] },
    { address: NPM, topics: [TRANSFER_TOPIC, topic(helper), topic(gauge), topic(81n)] },
    { address: gauge, topics: [GAUGE_DEPOSIT_TOPIC, topic(helper), topic(signer.address), topic(81n)] },
    // staked for someone else
    { address: NPM, topics: [TRANSFER_TOPIC, topic(0n), topic(helper), topic(82n)] },
    { address: gauge, topics: [GAUGE_DEPOSIT_TOPIC, topic(helper), topic(other), topic(82n)] },
  ];
  assert.deepEqual(mintedPositions(zapLogs, NPM, signer.address), ['81']);
  // minted to a helper that passes it on to the wallet
  const passed = [
    { address: NPM, topics: [TRANSFER_TOPIC, topic(0n), topic(helper), topic(83n)] },
    { address: NPM, topics: [TRANSFER_TOPIC, topic(helper), topic(signer.address), topic(83n)] },
  ];
  assert.deepEqual(mintedPositions(passed, NPM, signer.address), ['83']);
  // an existing position staked or unstaked: not new
  const existing = [
    { address: NPM, topics: [TRANSFER_TOPIC, topic(signer.address), topic(gauge), topic(84n)] },
    { address: gauge, topics: [GAUGE_DEPOSIT_TOPIC, topic(signer.address), topic(signer.address), topic(84n)] },
    { address: NPM, topics: [TRANSFER_TOPIC, topic(gauge), topic(signer.address), topic(85n)] },
  ];
  assert.deepEqual(mintedPositions(existing, NPM, signer.address), []);
});

test('app.uniswap.org gets the wallet too; a sign-in counts for the site that asks, not for the other one', async () => {
  const UNISWAP = 'https://app.uniswap.org';
  assert.equal(isWalletOrigin(UNISWAP), true);
  assert.equal(isWalletOrigin(AERO), true);
  assert.equal(isWalletOrigin('https://uniswap.org'), false, 'only the app, not the info site');
  assert.equal(isWalletOrigin('http://app.uniswap.org'), false);
  assert.equal(isWalletOrigin('https://app.uniswap.org.evil.com'), false);
  assert.equal(isWalletOrigin('https://www.sushi.com'), true);
  assert.equal(isWalletOrigin('https://sushi.com.evil.com'), false);
  assert.equal(isWalletOrigin('https://defillama.com'), true);
  assert.equal(isWalletOrigin('https://swap.defillama.com'), true);
  assert.equal(isWalletOrigin('https://defillama.com.evil.com'), false);
  assert.equal(isWalletOrigin('https://evil-defillama.com'), false);
  // PancakeSwap moved to pancake.xyz (pancakeswap.finance redirects every page there); the old name stays for old links
  assert.equal(isWalletOrigin('https://pancake.xyz'), true);
  assert.equal(isWalletOrigin('https://www.pancake.xyz'), true);
  assert.equal(isWalletOrigin('https://pancakeswap.finance'), true);
  assert.equal(isWalletOrigin('https://pancake.xyz.evil.com'), false);
  assert.equal(isWalletOrigin('https://evilpancake.xyz'), false);
  assert.equal(isWalletOrigin('http://pancake.xyz'), false);
  assert.equal(isWalletOrigin('https://www.phar.gg'), true);
  assert.equal(isWalletOrigin('https://phar.gg'), true);
  assert.equal(isWalletOrigin('https://app.kittenswap.finance'), true);
  assert.equal(isWalletOrigin('https://kittenswap.finance'), true);
  assert.equal(isWalletOrigin('https://app.kittenswap.finance.evil.com'), false);
  assert.equal(isWalletOrigin('https://www.hybra.finance'), true);
  assert.equal(isWalletOrigin('https://hybra.finance'), true);
  assert.equal(isWalletOrigin('https://hybra.finance.evil.com'), false);
  assert.equal(isWalletOrigin('https://supernova.xyz'), true);
  assert.equal(isWalletOrigin('https://www.supernova.xyz'), true);
  assert.equal(isWalletOrigin('https://supernova.xyz.evil.com'), false);
  assert.equal(isWalletOrigin('https://app.alandale.xyz'), true);
  assert.equal(isWalletOrigin('https://alandale.xyz'), true);
  assert.equal(isWalletOrigin('https://app.alandale.xyz.evil.com'), false);
  assert.equal(isWalletOrigin('https://www.ramses.xyz'), true);
  assert.equal(isWalletOrigin('https://ramses.xyz'), true);
  assert.equal(isWalletOrigin('https://ramses.xyz.evil.com'), false);
  assert.equal(isWalletOrigin('https://phar.gg.evil.com'), false);
  assert.equal(isWalletOrigin('http://www.phar.gg'), false);
  // Blackhole (its app runs on blackhole.xyz itself) and Thena (www.thena.fi leads to thena.fi)
  assert.equal(isWalletOrigin('https://blackhole.xyz'), true);
  assert.equal(isWalletOrigin('https://www.blackhole.xyz'), true);
  assert.equal(isWalletOrigin('https://blackhole.xyz.evil.com'), false);
  assert.equal(isWalletOrigin('https://thena.fi'), true);
  assert.equal(isWalletOrigin('https://www.thena.fi'), true);
  assert.equal(isWalletOrigin('https://thena.fi.evil.com'), false);
  assert.equal(isWalletOrigin('http://thena.fi'), false);
  assert.equal(isAeroOrigin(UNISWAP), false);

  const { wallet, asked } = setup();
  assert.deepEqual((await wallet.handle(UNISWAP, 'eth_requestAccounts', [])).result, [signer.address]);
  const own = 'app.uniswap.org wants you to sign in with your Ethereum account:\n' + signer.address;
  await wallet.handle(UNISWAP, 'personal_sign', [own, signer.address]);
  assert.equal(asked.at(-1)!.warning, undefined);
  // aero.xyz asking for a Uniswap sign-in (or the other way round) is flagged
  await wallet.handle(AERO, 'personal_sign', [own, signer.address]);
  assert.match(asked.at(-1)!.warning ?? '', /anderen Seite/);
  const aero = 'aero.xyz wants you to sign in with your Ethereum account:\n' + signer.address;
  await wallet.handle(UNISWAP, 'personal_sign', [aero, signer.address]);
  assert.match(asked.at(-1)!.warning ?? '', /anderen Seite/);
});

test("Hyperliquid's actions from a page: the block switch is named, any other one is called unreadable", async () => {
  const { wallet, asked } = setup();
  const sign = async (action: Record<string, unknown>) => {
    const message = { source: 'a', connectionId: actionHash(action, Date.now() - 800) };
    const typed = { domain: L1_DOMAIN, types: { ...AGENT_TYPES, EIP712Domain: [] }, primaryType: 'Agent', message };
    const answer = await wallet.handle('https://www.ramses.xyz', 'eth_signTypedData_v4', [signer.address, JSON.stringify(typed)]);
    assert.equal(verifyTypedData(L1_DOMAIN, AGENT_TYPES, message, String(answer.result)), signer.address, JSON.stringify(answer.error));
    return asked[asked.length - 1]!;
  };
  const on = await sign(bigBlocksAction(true));
  assert.match(on.lines.join(' '), /Große Blöcke auf HyperEVM einschalten.*Netzwerk: Hyperliquid/);
  assert.equal(on.warning, undefined);
  assert.match((await sign(bigBlocksAction(false))).lines.join(' '), /ausschalten/);
  const other = await sign({ type: 'order', orders: [] });
  assert.match(other.lines.join(' '), /Aktion auf Hyperliquid/);
  assert.match(other.warning ?? '', /jede Aktion auf deinem Hyperliquid-Konto/);
});

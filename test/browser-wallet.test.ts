import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Transaction, Wallet, toBeHex, verifyMessage, verifyTypedData, zeroPadValue } from 'ethers';
import { isSameTx } from '../src/app/wallet-home.ts';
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

/** DEXes whose page has to ask first: nobody says who runs it (CommunityV3), nobody has looked at it (Agni), or thieves had it twice. */
const ASK_FIRST: readonly string[] = ['community-v3', 'agni', 'aerodrome', 'aerodrome-2', 'aerodrome-3', 'velodrome'];

test('the pages with the wallet are the same in the app and in the browser (BrowserPane.java), and every DEX has one of them but those whose page asks first', () => {
  const java = readFileSync(new URL('../android/app/src/main/java/de/aerobot/rebalancer/BrowserPane.java', import.meta.url), 'utf8');
  const origins = [...java.slice(java.indexOf('ORIGINS ='), java.indexOf('EVERYWHERE')).matchAll(/"(https:[^"]+)"/g)].map((match) => match[1]!.replace('*.', 'app.'));
  assert.ok(origins.length >= 40, String(origins.length));
  for (const origin of origins) assert.equal(isWalletOrigin(origin), true, origin);
  const hosts = [...java.slice(java.indexOf('static boolean isWalletSite'), java.indexOf('private boolean hasWallet')).matchAll(/host\.equals\("([^"]+)"\)/g)].map((match) => `https://${match[1]}`);
  for (const host of hosts) assert.ok(isWalletOrigin(host) && origins.includes(host), host);
  assert.equal(new Set(hosts).size + 1, new Set(origins).size, 'und die Seiten unter aero.xyz');
  for (const dex of Object.values(DEXES)) {
    const { origin } = new URL(dex.url);
    assert.deepEqual([origins.includes(origin), isWalletOrigin(origin)], Array(2).fill(!ASK_FIRST.includes(dex.id)), dex.id);
  }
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

const VICTIM = signer.address;
const THIEF = '0x000000000000000000000000000000000000dEaD';
const TOKEN = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const signTyped = (wallet: BrowserWallet, primaryType: string, types: Record<string, { name: string; type: string }[]>, message: object, domain: object = { name: 'Seaport', version: '1.6', chainId: 8453, verifyingContract: THIEF }) =>
  wallet.handle(AERO, 'eth_signTypedData_v4', [VICTIM, JSON.stringify({ domain, primaryType, types, message })]);

test('signatures: an order that gives everything away for nothing says so first', async () => {
  const { wallet, asked } = setup();
  const item = [{ name: 'itemType', type: 'uint8' }, { name: 'token', type: 'address' }, { name: 'identifierOrCriteria', type: 'uint256' }, { name: 'startAmount', type: 'uint256' }, { name: 'endAmount', type: 'uint256' }];
  const types = { OrderComponents: [{ name: 'offerer', type: 'address' }, { name: 'offer', type: 'OfferItem[]' }, { name: 'consideration', type: 'ConsiderationItem[]' }], OfferItem: item, ConsiderationItem: [...item, { name: 'recipient', type: 'address' }] };
  const offer = [{ itemType: 2, token: TOKEN, identifierOrCriteria: '7', startAmount: '1', endAmount: '1' }];
  const paid = (recipient: string, amount: string) => [{ itemType: 0, token: '0x0000000000000000000000000000000000000000', identifierOrCriteria: '0', startAmount: amount, endAmount: amount, recipient }];
  await signTyped(wallet, 'OrderComponents', types, { offerer: VICTIM, offer, consideration: paid(THIEF, '1') });
  assert.match(asked[0]!.warning!, /^ACHTUNG: Du würdest alles Genannte verschenken/);
  assert.ok(asked[0]!.lines.some((line) => /^Du gibst: NFT #7 von 0x8335/.test(line)), asked[0]!.lines.join(' | '));
  assert.ok(asked[0]!.lines.includes('Du bekommst: nichts'));
  // a real sale: what comes is named, and that somebody else can carry it out
  await signTyped(wallet, 'OrderComponents', types, { offerer: VICTIM, offer, consideration: paid(VICTIM, '2000000000000000000') });
  assert.ok(asked[1]!.lines.includes('Du bekommst: 2 ETH'), asked[1]!.lines.join(' | '));
  assert.match(asked[1]!.warning!, /^Das ist ein Verkaufsauftrag/);
});

test('signatures: a swap order whose proceeds go to somebody else, or without a least amount', async () => {
  const { wallet, asked } = setup();
  const types = { Order: ['sellToken', 'buyToken', 'receiver'].map((name) => ({ name, type: 'address' })).concat(['sellAmount', 'buyAmount'].map((name) => ({ name, type: 'uint256' }))) };
  await signTyped(wallet, 'Order', types, { sellToken: TOKEN, buyToken: TOKEN, receiver: THIEF, sellAmount: '5', buyAmount: '0' }, { name: 'Gnosis Protocol', chainId: 8453, verifyingContract: THIEF });
  assert.match(asked[0]!.warning!, /geht an eine andere Adresse \(0x0{36}dEaD\)\. ACHTUNG: Der Auftrag verlangt keinen Mindestbetrag/);
});

test('signatures: a hash nobody can read and an unknown structure are warned about', async () => {
  const { wallet, asked } = setup();
  const named = () => asked[asked.length - 1]!.lines.slice(-2);
  await wallet.handle(AERO, 'personal_sign', [`0x${'9c'.repeat(32)}`, VICTIM]);
  assert.match(asked[0]!.warning!, /Unlesbare Prüfsumme/);
  assert.deepEqual(named(), [`Seite: ${new URL(AERO).hostname}`, `Konto: ${VICTIM}`], 'wer fragt, und für welches Konto');
  await signTyped(wallet, 'Anything', { Anything: [{ name: 'x', type: 'uint256' }] }, { x: '1' });
  assert.match(asked[1]!.warning!, /Diese Unterschrift kann ein Auftrag sein/);
  assert.deepEqual(named(), [`Seite: ${new URL(AERO).hostname}`, `Konto: ${VICTIM}`]);
  // a sign-in in plain words stays without a warning
  await wallet.handle(AERO, 'personal_sign', ['Willkommen bei Aero', VICTIM]);
  assert.equal(asked[2]!.warning, undefined);
});

test('a transfer is replaced only when the node tells the truth about the old one', async () => {
  const raw = await signer.signTransaction({ type: 2, chainId: 8453n, nonce: 7, to: TOKEN, value: 5n, data: '0x1234', gasLimit: 50_000n, maxFeePerGas: 9n, maxPriorityFeePerGas: 2n });
  const tx = Transaction.from(raw);
  const told = { type: '0x2', nonce: '0x7', to: TOKEN, value: '0x5', input: '0x1234', gas: '0xc350', maxFeePerGas: '0x9', maxPriorityFeePerGas: '0x2', accessList: [], r: tx.signature!.r, s: tx.signature!.s, yParity: `0x${tx.signature!.yParity}` };
  assert.equal(isSameTx(told, tx.hash!, '8453', VICTIM), true);
  assert.equal(isSameTx({ ...told, r: `0x${BigInt(tx.signature!.r).toString(16)}` }, tx.hash!, '8453', VICTIM), true, 'ohne führende Nullen');
  for (const lie of [{ to: THIEF }, { value: '0x6' }, { input: '0x' }, { nonce: '0x8' }, { to: undefined }]) assert.equal(isSameTx({ ...told, ...lie }, tx.hash!, '8453', VICTIM), false, JSON.stringify(lie));
  assert.equal(isSameTx(told, tx.hash!, '1', VICTIM), false);
  assert.equal(isSameTx(told, tx.hash!, '8453', THIEF), false);
});

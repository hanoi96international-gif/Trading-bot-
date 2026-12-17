// The app's WalletConnect wallet (src/walletconnect) against the official client of WalletConnect
// (@walletconnect/sign-client, as DEX pages use it) over a relay in memory: pairing through the link, the session with
// EVM and Solana accounts, requests answered with a result and with "rejected", events, the app suspended (iOS) with
// a request waiting at the relay, disconnecting from both sides.
// npm run e2e:walletconnect
// WC_LIVE=1 NODE_USE_ENV_PROXY=1 npm run e2e:walletconnect: the same over the real relay of WalletConnect
// (relay.walletconnect.org, with the app's project id; Node's own WebSocket, which takes the proxy)
import assert from 'node:assert/strict';
import { SignClient } from '@walletconnect/sign-client';
import WebSocket from 'ws';
import { RELAY_URL, approvedNamespaces, type SocketLike, WalletConnect, type WcProposal, type WcRequest } from '../src/walletconnect/client.ts';
import { APP_PROJECT_ID } from '../src/app/walletconnect-ui.ts';
import { type MockRelay, startMockRelay } from './walletconnect-relay.ts';

const EVM = '0x1111111111111111111111111111111111111111';
const SOLANA = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const EVM_CHAINS = ['eip155:8453', 'eip155:1', 'eip155:42161'];

let checks = 0;
function ok(text: string): void {
  checks++;
  console.log(`✔ ${text}`);
}

async function until<T>(what: string, read: () => T | undefined | false, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Zeit abgelaufen: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const LIVE = process.env.WC_LIVE === '1';
const relay: MockRelay | undefined = LIVE ? undefined : await startMockRelay();
const relayUrl = relay?.url ?? RELAY_URL;
const projectId = LIVE ? APP_PROJECT_ID : 'a'.repeat(32);
/** The wallet's socket: the `ws` package for the relay in memory, Node's own WebSocket (with the proxy) for the real one. */
const socket = (url: string): SocketLike => (LIVE ? (new globalThis.WebSocket(url) as unknown as SocketLike) : (new WebSocket(url) as unknown as SocketLike));
const store = new Map<string, string>();
const proposals: WcProposal[] = [];
const requests: WcRequest[] = [];
const logs: string[] = [];
const wallet = new WalletConnect({
  storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
  projectId: () => projectId,
  metadata: { name: 'Conan Money', url: 'https://hanoi96international-gif.github.io/Trading-bot-/', icons: [] },
  relayUrl,
  socket,
  onProposal: (proposal) => proposals.push(proposal),
  onRequest: (request) => requests.push(request),
  onChange: () => undefined,
  log: (text) => logs.push(text),
});

const dapp = await SignClient.init({
  projectId: LIVE ? APP_PROJECT_ID : 'b'.repeat(32),
  relayUrl,
  metadata: { name: 'Test-DEX', description: 'DEX im Test', url: 'https://dex.example', icons: ['https://dex.example/icon.png'] },
  storageOptions: { database: ':memory:' },
  telemetryEnabled: false,
  logger: 'silent',
} as Parameters<typeof SignClient.init>[0]);

try {
  // ---------------------------------------------------------------- pairing and session
  const { uri, approval: approvalOf } = await dapp.connect({
    optionalNamespaces: {
      eip155: { chains: ['eip155:8453', 'eip155:1', 'eip155:999999'], methods: ['eth_sendTransaction', 'personal_sign'], events: ['chainChanged', 'accountsChanged'] },
      solana: { chains: ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'], methods: ['solana_signTransaction', 'solana_signMessage'], events: [] },
    },
  });
  // a page waits for the answer right away (the official client drops one that comes before approval() is called)
  const approval = approvalOf();
  assert.ok(uri?.startsWith('wc:'));
  await wallet.pair(uri!);
  const proposal = await until('Vorschlag der Seite', () => proposals[0]);
  assert.equal(proposal.proposer.metadata.name, 'Test-DEX');
  assert.equal(proposal.proposer.metadata.url, 'https://dex.example');
  ok('Link der Seite gekoppelt, ihr Vorschlag kam an (Name und Adresse der Seite)');

  const namespaces = approvedNamespaces(proposal, { evm: EVM, evmChains: EVM_CHAINS, solana: SOLANA });
  assert.deepEqual(namespaces.eip155!.chains, ['eip155:8453', 'eip155:1']);
  assert.deepEqual(namespaces.solana!.accounts, [`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:${SOLANA}`]);
  const own = await wallet.approve(proposal, namespaces);
  const session = await approval;
  assert.equal(session.topic, own.topic);
  assert.deepEqual(session.namespaces.eip155!.accounts, [`eip155:8453:${EVM}`, `eip155:1:${EVM}`]);
  assert.equal(session.peer.metadata.name, 'Conan Money');
  await until('Bestätigung der Seite', () => wallet.session(own.topic)?.acknowledged);
  ok('Session steht: Seite sieht die EVM- und die Solana-Adresse, die App ihre Bestätigung');

  // ---------------------------------------------------------------- requests
  const signed = dapp.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x68656c6c6f', EVM] } });
  const first = await until('Anfrage personal_sign', () => requests.find((entry) => entry.method === 'personal_sign'));
  assert.equal(first.chainId, 'eip155:8453');
  assert.deepEqual(first.params, ['0x68656c6c6f', EVM]);
  await wallet.respond(first, { result: '0x' + 'ab'.repeat(65) });
  assert.equal(await signed, '0x' + 'ab'.repeat(65));
  ok('Anfrage personal_sign kam an, die Antwort der App kam bei der Seite an');

  const sent = assert.rejects(
    dapp.request({ topic: session.topic, chainId: 'eip155:1', request: { method: 'eth_sendTransaction', params: [{ from: EVM, to: EVM, value: '0x0' }] } }),
    (error: { code?: number; message?: string }) => error.code === 5000,
  );
  const second = await until('Anfrage eth_sendTransaction', () => requests.find((entry) => entry.method === 'eth_sendTransaction'));
  await wallet.respond(second, { error: { code: 5000, message: 'Abgelehnt.' } });
  await sent;
  ok('Abgelehnte Transaktion: die Seite bekommt Fehler 5000');

  const solanaSigned = dapp.request<{ signature: string }>({
    topic: session.topic,
    chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    request: { method: 'solana_signMessage', params: { message: '3yZe7d', pubkey: SOLANA } },
  });
  const third = await until('Anfrage solana_signMessage', () => requests.find((entry) => entry.method === 'solana_signMessage'));
  await wallet.respond(third, { result: { signature: '5'.repeat(88) } });
  assert.deepEqual(await solanaSigned, { signature: '5'.repeat(88) });
  ok('Solana: signMessage über dieselbe Session');

  // ---------------------------------------------------------------- events
  const events: { name: string; data: unknown; chainId: string }[] = [];
  dapp.on('session_event', (event) => events.push({ name: event.params.event.name, data: event.params.event.data, chainId: event.params.chainId }));
  await wallet.emitEvent(session.topic, 'chainChanged', 1, 'eip155:1');
  const changed = await until('chainChanged bei der Seite', () => events[0]);
  assert.deepEqual(changed, { name: 'chainChanged', data: 1, chainId: 'eip155:1' });
  ok('Ereignis chainChanged kam bei der Seite an');

  // ---------------------------------------------------------------- the app suspended (iPhone): the request waits at the relay
  wallet.close();
  const later = dapp.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x01', EVM] } });
  await new Promise((resolve) => setTimeout(resolve, LIVE ? 3000 : 500));
  assert.equal(requests.filter((entry) => entry.method === 'personal_sign').length, 1);
  wallet.wake();
  const fourth = await until('Anfrage nach dem Aufwachen', () => requests.filter((entry) => entry.method === 'personal_sign')[1]);
  await wallet.respond(fourth, { result: '0x' + 'cd'.repeat(65) });
  assert.equal(await later, '0x' + 'cd'.repeat(65));
  ok('App war weg (Hintergrund): die Anfrage wartete am Relay und kam nach dem Aufwachen an');

  // ---------------------------------------------------------------- state survives a restart of the app
  const restarted = new WalletConnect({
    storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
    projectId: () => projectId,
    metadata: { name: 'Conan Money', url: 'https://hanoi96international-gif.github.io/Trading-bot-/' },
    relayUrl,
    socket,
    onProposal: () => undefined,
    onRequest: (request) => requests.push(request),
    onChange: () => undefined,
    log: () => undefined,
  });
  wallet.close();
  assert.equal(restarted.sessions.length, 1);
  restarted.wake();
  const afterRestart = dapp.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x02', EVM] } });
  const fifth = await until('Anfrage nach dem Neustart', () => requests.filter((entry) => entry.method === 'personal_sign')[2]);
  await restarted.respond(fifth, { result: '0x' + 'ef'.repeat(65) });
  assert.equal(await afterRestart, '0x' + 'ef'.repeat(65));
  ok('Neustart der App: die Session ist noch da und antwortet');

  // ---------------------------------------------------------------- disconnecting
  const deleted: string[] = [];
  dapp.on('session_delete', (event) => deleted.push(event.topic));
  await restarted.disconnect(session.topic);
  await until('session_delete bei der Seite', () => deleted[0]);
  assert.equal(restarted.sessions.length, 0);
  ok('Trennen in der App: die Seite bekommt session_delete');

  // the page ends a second session
  const second2 = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:8453'], methods: ['personal_sign'], events: [] } } });
  const approval2 = second2.approval();
  const proposalCount = proposals.length;
  const proposalsSeen: WcProposal[] = [];
  const third2 = new WalletConnect({
    storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
    projectId: () => projectId,
    metadata: { name: 'Conan Money', url: 'https://example.org' },
    relayUrl,
    socket,
    onProposal: (entry) => proposalsSeen.push(entry),
    onRequest: () => undefined,
    onChange: () => undefined,
    log: () => undefined,
  });
  restarted.close();
  await third2.pair(second2.uri!);
  const p2 = await until('zweiter Vorschlag', () => proposalsSeen[0]);
  assert.equal(proposals.length, proposalCount);
  await third2.approve(p2, approvedNamespaces(p2, { evm: EVM, evmChains: EVM_CHAINS }));
  const s2 = await approval2;
  await dapp.disconnect({ topic: s2.topic, reason: { code: 6000, message: 'User disconnected.' } });
  await until('Trennen durch die Seite', () => third2.sessions.length === 0);
  ok('Trennen auf der Seite: die App vergisst die Session');

  // a proposal the user rejects
  const third3 = await dapp.connect({ optionalNamespaces: { eip155: { chains: ['eip155:8453'], methods: ['personal_sign'], events: [] } } });
  const refused = assert.rejects(third3.approval(), (error: { code?: number; message?: string }) => error.code === 5000);
  await third2.pair(third3.uri!);
  const p3 = await until('dritter Vorschlag', () => proposalsSeen[1]);
  await third2.reject(p3);
  await refused;
  ok('Abgelehnte Verbindung: die Seite bekommt die Absage');

  // namespaces the app cannot serve
  assert.throws(
    () => approvedNamespaces({ requiredNamespaces: { cosmos: { chains: ['cosmos:cosmoshub-4'], methods: [], events: [] } }, optionalNamespaces: {} }, { evm: EVM, evmChains: EVM_CHAINS }),
    /cosmos/,
  );
  assert.throws(
    () => approvedNamespaces({ requiredNamespaces: { eip155: { chains: ['eip155:999999'], methods: [], events: [] } }, optionalNamespaces: {} }, { evm: EVM, evmChains: EVM_CHAINS }),
    /999999/,
  );
  ok('Verlangte Chains, die die App nicht kennt: Absage mit Grund');
  third2.close();
  if (relay) assert.ok(relay.connections.every((url) => /auth=/.test(url) && /projectId=/.test(url)));
  console.log(`\nWalletConnect${LIVE ? ' (echter Relay)' : ''}: ${checks} Prüfungen grün.`);
} finally {
  wallet.close();
  await dapp.core.relayer.transportClose().catch(() => undefined);
  await relay?.close();
}
process.exit(0);

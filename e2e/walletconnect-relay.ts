// A relay of WalletConnect for the tests, in memory: irn_subscribe, irn_batchSubscribe, irn_unsubscribe, irn_publish,
// irn_batchFetchMessages and the delivery as irn_subscription (acknowledged by the client). Messages wait for topics
// nobody listens to yet, like the real relay's mailbox, until their ttl ends. Like the real relay it knows clients by
// the key in their token ("iss"): a message counts as delivered to a client once acknowledged, also over a later
// connection, and never goes back to the client that published it.
import { type WebSocket, WebSocketServer } from 'ws';

interface Stored {
  topic: string;
  message: string;
  publishedAt: number;
  tag: number;
  expiresAt: number;
  /** Identity (key) of the client that published it. */
  from: string;
  /** Identities that acknowledged it. */
  delivered: Set<string>;
  /** Connections it went out on (waiting for the acknowledgement). */
  sent: Set<number>;
}

export interface MockRelay {
  url: string;
  /** Every publish, for checks: topic, tag and who sent it. */
  published: { topic: string; tag: number; from: string }[];
  /** URL of every connection (auth, projectId). */
  connections: string[];
  /** Ends all connections (as when the phone suspends the app). */
  dropAll(): void;
  close(): Promise<void>;
}

export async function startMockRelay(port = 0): Promise<MockRelay> {
  const server = new WebSocketServer({ host: '127.0.0.1', port });
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address();
  const url = `ws://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`;
  const store: Stored[] = [];
  const clients = new Map<number, { socket: WebSocket; identity: string; topics: Map<string, string> }>();
  /** Deliveries waiting for their acknowledgement: id → message and identity. */
  const unacked = new Map<number, { entry: Stored; identity: string }>();
  const published: MockRelay['published'] = [];
  const connections: string[] = [];
  let nextClient = 1;
  let nextSub = 1;
  let nextId = 1;

  const deliver = (clientId: number, entry: Stored) => {
    const client = clients.get(clientId);
    const subId = client?.topics.get(entry.topic);
    if (!client || !subId || entry.from === client.identity || entry.delivered.has(client.identity) || entry.sent.has(clientId) || entry.expiresAt < Date.now()) {
      return;
    }
    entry.sent.add(clientId);
    const id = Date.now() * 1000 + nextId++;
    unacked.set(id, { entry, identity: client.identity });
    client.socket.send(
      JSON.stringify({
        id,
        jsonrpc: '2.0',
        method: 'irn_subscription',
        params: { id: subId, data: { topic: entry.topic, message: entry.message, publishedAt: entry.publishedAt, tag: entry.tag } },
      }),
    );
  };

  server.on('connection', (socket, request) => {
    const clientId = nextClient++;
    connections.push(request.url ?? '');
    clients.set(clientId, { socket, identity: identityOf(request.url ?? '') ?? `connection-${clientId}`, topics: new Map() });
    socket.on('close', () => clients.delete(clientId));
    socket.on('message', (raw) => {
      let message: { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown };
      try {
        message = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!message.method) {
        // acknowledgement of a delivery
        const waiting = unacked.get(Number(message.id));
        if (waiting && message.result === true) {
          unacked.delete(Number(message.id));
          waiting.entry.delivered.add(waiting.identity);
        }
        return;
      }
      const client = clients.get(clientId)!;
      const answer = (result: unknown) => socket.send(JSON.stringify({ id: message.id, jsonrpc: '2.0', result }));
      const put = (topic: string, text: string, tag: number, ttl: number) => {
        const entry: Stored = {
          topic,
          message: text,
          publishedAt: Date.now(),
          tag,
          expiresAt: Date.now() + ttl * 1000,
          from: client.identity,
          delivered: new Set(),
          sent: new Set(),
        };
        store.push(entry);
        published.push({ topic, tag, from: client.identity });
        for (const id of clients.keys()) deliver(id, entry);
      };
      const subscribe = (topic: string) => {
        let id = client.topics.get(topic);
        if (!id) {
          id = `sub-${nextSub++}`;
          client.topics.set(topic, id);
        }
        return id;
      };
      switch (message.method) {
        case 'irn_subscribe': {
          const topic = String(message.params?.topic);
          answer(subscribe(topic));
          setTimeout(() => store.filter((entry) => entry.topic === topic).forEach((entry) => deliver(clientId, entry)), 5);
          return;
        }
        case 'irn_batchSubscribe': {
          const topics = (message.params?.topics as string[]) ?? [];
          answer(topics.map(subscribe));
          setTimeout(() => store.filter((entry) => topics.includes(entry.topic)).forEach((entry) => deliver(clientId, entry)), 5);
          return;
        }
        case 'irn_unsubscribe':
          client.topics.delete(String(message.params?.topic));
          answer(true);
          return;
        case 'irn_batchUnsubscribe':
          for (const sub of (message.params?.subscriptions as { topic: string }[]) ?? []) client.topics.delete(sub.topic);
          answer(true);
          return;
        case 'irn_batchFetchMessages':
          answer({ messages: [], hasMore: false });
          return;
        case 'irn_publish': {
          const params = message.params ?? {};
          put(String(params.topic), String(params.message), Number(params.tag ?? 0), Number(params.ttl ?? 300));
          answer(true);
          return;
        }
        // the newer official clients publish the proposal and the approval with methods of their own; the relay
        // subscribes the sender to the topic it answers on (the client skips its own irn_subscribe)
        case 'wc_proposeSession': {
          const params = message.params ?? {};
          subscribe(String(params.pairingTopic));
          put(String(params.pairingTopic), String(params.sessionProposal), 1100, Number(params.ttl ?? 300));
          answer(true);
          return;
        }
        case 'wc_approveSession': {
          const params = message.params ?? {};
          subscribe(String(params.sessionTopic));
          put(String(params.pairingTopic), String(params.sessionProposalResponse), 1101, Number(params.ttl ?? 300));
          put(String(params.sessionTopic), String(params.sessionSettlementRequest), 1102, Number(params.ttl ?? 300));
          answer(true);
          return;
        }
        default:
          socket.send(JSON.stringify({ id: message.id, jsonrpc: '2.0', error: { code: -32601, message: `unknown ${message.method}` } }));
      }
    });
  });

  return {
    url,
    published,
    connections,
    dropAll: () => {
      for (const client of clients.values()) client.socket.terminate();
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of clients.values()) client.socket.terminate();
        server.close(() => resolve());
      }),
  };
}

/** The client's key: "iss" of the token in the URL (did:key:…). */
function identityOf(url: string): string | undefined {
  const token = new URL(url, 'ws://relay').searchParams.get('auth');
  const payload = token?.split('.')[1];
  if (!payload) return undefined;
  try {
    const iss = (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { iss?: unknown }).iss;
    return typeof iss === 'string' ? iss : undefined;
  } catch {
    return undefined;
  }
}

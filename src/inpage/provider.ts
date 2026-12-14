// Wallet provider for aero.xyz in the app's browser (EIP-1193, announced with EIP-6963 and as window.ethereum).
// The app puts this script into the page before the page's own scripts run. It only passes requests on: through
// `window.aeroWallet` (a message channel the app offers only to aero.xyz) to the app, which shows every transaction
// and signature to the user and answers. No key or secret is ever in the page.

interface Channel {
  postMessage(message: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

interface Answer {
  id: number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
  events?: { event: string; data: unknown }[];
}

type Listener = (...args: unknown[]) => void;

// An icon for wallet lists: the bot's arrows on the app's colours.
const ICON =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="#0E1015"/>' +
      '<path d="M30 40a20 20 0 0 1 34-10l6-6v18H52l7-7a12 12 0 0 0-21 5z" fill="#4F8BFF"/>' +
      '<path d="M66 56a20 20 0 0 1-34 10l-6 6V54h18l-7 7a12 12 0 0 0 21-5z" fill="#3DDC97"/></svg>',
  );

(() => {
  const w = window as unknown as Record<string, unknown> & Window;
  const channel = w.aeroWallet as Channel | undefined;
  if (!channel || w.__aeroBotProvider) return;

  const listeners = new Map<string, Set<Listener>>();
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();
  let nextId = 1;
  let chainId: string | null = null;
  let accounts: string[] = [];

  const emit = (event: string, ...args: unknown[]) => {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      try {
        listener(...args);
      } catch (error) {
        setTimeout(() => {
          throw error;
        });
      }
    }
  };

  const track = (method: string, result: unknown) => {
    if ((method === 'eth_accounts' || method === 'eth_requestAccounts') && Array.isArray(result)) {
      const next = result.map(String);
      if (next.join() !== accounts.join()) {
        accounts = next;
        emit('accountsChanged', accounts);
      }
    }
    if (method === 'eth_chainId' && typeof result === 'string' && result !== chainId) {
      const first = chainId === null;
      chainId = result;
      if (first) emit('connect', { chainId });
      else emit('chainChanged', chainId);
    }
  };

  channel.onmessage = (event) => {
    let answer: Answer;
    try {
      answer = JSON.parse(String(event.data)) as Answer;
    } catch {
      return;
    }
    for (const item of answer.events ?? []) {
      if (item.event === 'chainChanged' && typeof item.data === 'string') {
        if (item.data === chainId) continue;
        chainId = item.data;
      }
      emit(item.event, item.data);
    }
    const request = pending.get(answer.id);
    if (!request) return;
    pending.delete(answer.id);
    if (answer.error) {
      const error = new Error(answer.error.message) as Error & { code: number; data?: unknown };
      error.code = answer.error.code;
      error.data = answer.error.data;
      request.reject(error);
    } else {
      request.resolve(answer.result === undefined ? null : answer.result);
    }
  };

  const request = (args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown> => {
    if (!args || typeof args.method !== 'string') {
      return Promise.reject(Object.assign(new Error('Ungültige Anfrage'), { code: -32600 }));
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      channel.postMessage(JSON.stringify({ id, method: args.method, params: args.params ?? [] }));
    }).then((result) => {
      track(args.method, result);
      return result;
    });
  };

  type Callback = (error: unknown, response?: unknown) => void;
  type Payload = { id?: unknown; jsonrpc?: string; method: string; params?: unknown[] };
  const legacy = (payload: Payload, callback: Callback) => {
    request(payload).then(
      (result) => callback(null, { id: payload.id, jsonrpc: '2.0', result }),
      (error) => callback(error),
    );
  };

  const provider = {
    isAeroBot: true,
    isMetaMask: false,
    get chainId() {
      return chainId;
    },
    get networkVersion() {
      return chainId === null ? null : String(parseInt(chainId, 16));
    },
    get selectedAddress() {
      return accounts[0] ?? null;
    },
    isConnected: () => true,
    request,
    on(event: string, listener: Listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
      return provider;
    },
    once(event: string, listener: Listener) {
      const wrapped: Listener = (...args) => {
        provider.removeListener(event, wrapped);
        listener(...args);
      };
      return provider.on(event, wrapped);
    },
    removeListener(event: string, listener: Listener) {
      listeners.get(event)?.delete(listener);
      return provider;
    },
    off(event: string, listener: Listener) {
      return provider.removeListener(event, listener);
    },
    removeAllListeners(event?: string) {
      if (event) listeners.delete(event);
      else listeners.clear();
      return provider;
    },
    enable: () => request({ method: 'eth_requestAccounts' }),
    sendAsync: legacy,
    send(methodOrPayload: string | Payload, paramsOrCallback?: unknown[] | Callback): unknown {
      if (typeof methodOrPayload === 'string') return request({ method: methodOrPayload, params: paramsOrCallback as unknown[] });
      if (typeof paramsOrCallback === 'function') return legacy(methodOrPayload, paramsOrCallback);
      return request(methodOrPayload);
    },
  };

  Object.defineProperty(w, '__aeroBotProvider', { value: provider });
  try {
    Object.defineProperty(w, 'ethereum', { value: provider, configurable: true, enumerable: true, writable: false });
  } catch {
    // another script defined it first; EIP-6963 still announces this one
  }
  w.dispatchEvent(new Event('ethereum#initialized'));

  const info = Object.freeze({
    uuid: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : '6f1f5d3e-7b0c-4c8e-9a51-5a3c2e1d0b9f',
    name: 'Aero-Bot',
    icon: ICON,
    rdns: 'de.aerobot.rebalancer',
  });
  const announce = () => {
    w.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  };
  w.addEventListener('eip6963:requestProvider', announce);
  announce();

  // chain and account known early (some pages read provider.chainId right away)
  void request({ method: 'eth_chainId' }).catch(() => undefined);
  void request({ method: 'eth_accounts' }).catch(() => undefined);
})();

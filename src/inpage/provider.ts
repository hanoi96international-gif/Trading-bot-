// Wallet provider for aero.xyz in the app's browser (EIP-1193, announced with EIP-6963 and as window.ethereum), and
// a Solana wallet for Solana pages (Wallet Standard).
// The app puts this script into the page before the page's own scripts run. It only passes requests on: through
// `window.aeroWallet` (a message channel the app offers only to aero.xyz) to the app, which shows every transaction
// and signature to the user and answers. No key or secret is ever in the page.
import LOGO from '../assets/logo.webp';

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

// The icon for wallet lists: the app's logo (EIP-6963 wants a data: URL, the build makes one).
const ICON = LOGO;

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
    name: 'Conan Money',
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

  // ---------------------------------------------------------------- Solana (Wallet Standard)
  // The same wallet for Solana pages (orca.so, raydium.io, jup.ag, PancakeSwap on Solana): registered with the
  // Wallet Standard, which Solana's wallet adapters list by themselves. Requests go to the app as "solana_…"; the app
  // simulates every transaction and asks the user (src/app/solana-dapp-wallet.ts).
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const fromBase58 = (text: string): Uint8Array => {
    let value = 0n;
    for (const char of text) {
      const digit = ALPHABET.indexOf(char);
      if (digit < 0) throw new Error('Base58');
      value = value * 58n + BigInt(digit);
    }
    const bytes: number[] = [];
    while (value > 0n) {
      bytes.unshift(Number(value & 0xffn));
      value >>= 8n;
    }
    for (const char of text) {
      if (char !== '1') break;
      bytes.unshift(0);
    }
    return new Uint8Array(bytes);
  };
  const toBase64 = (bytes: Uint8Array): string => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

  const SOLANA_CHAINS = Object.freeze(['solana:mainnet']) as readonly string[];
  const SOLANA_FEATURES = Object.freeze(['solana:signAndSendTransaction', 'solana:signTransaction', 'solana:signMessage']) as readonly string[];
  type SolanaAccount = { address: string; publicKey: Uint8Array; chains: readonly string[]; features: readonly string[]; label?: string };
  let solanaAccount: SolanaAccount | null = null;
  const solanaListeners = new Set<(properties: { accounts?: SolanaAccount[] }) => void>();
  const solanaChanged = () => {
    for (const listener of [...solanaListeners]) {
      try {
        listener({ accounts: solanaAccount ? [solanaAccount] : [] });
      } catch {
        // a listener of the page
      }
    }
  };
  const solanaRequest = <T>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
    request({ method: `solana_${method}`, params: [params] }) as Promise<T>;
  const useAccount = (address: string | undefined) => {
    const next = address
      ? Object.freeze({ address, publicKey: fromBase58(address), chains: SOLANA_CHAINS, features: SOLANA_FEATURES, label: 'Conan Money' })
      : null;
    if ((next?.address ?? null) === (solanaAccount?.address ?? null)) return;
    solanaAccount = next;
    solanaChanged();
  };
  type Input = { account?: SolanaAccount; transaction?: Uint8Array; message?: Uint8Array };
  const solanaWallet = {
    version: '1.0.0' as const,
    name: 'Conan Money',
    icon: ICON,
    chains: SOLANA_CHAINS,
    get accounts() {
      return solanaAccount ? [solanaAccount] : [];
    },
    features: {
      'standard:connect': {
        version: '1.0.0',
        connect: async () => {
          const answer = await solanaRequest<{ address: string }>('connect');
          useAccount(answer.address);
          return { accounts: solanaAccount ? [solanaAccount] : [] };
        },
      },
      'standard:disconnect': {
        version: '1.0.0',
        disconnect: async () => {
          useAccount(undefined);
        },
      },
      'standard:events': {
        version: '1.0.0',
        on: (event: string, listener: (properties: { accounts?: SolanaAccount[] }) => void) => {
          if (event !== 'change') return () => undefined;
          solanaListeners.add(listener);
          return () => solanaListeners.delete(listener);
        },
      },
      'solana:signTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy', 0],
        signTransaction: async (...inputs: Input[]) => {
          const out: { signedTransaction: Uint8Array }[] = [];
          for (const input of inputs) {
            const answer = await solanaRequest<{ transaction: string }>('signTransaction', { transaction: toBase64(input.transaction!) });
            out.push({ signedTransaction: fromBase64(answer.transaction) });
          }
          return out;
        },
      },
      'solana:signAndSendTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy', 0],
        signAndSendTransaction: async (...inputs: Input[]) => {
          const out: { signature: Uint8Array }[] = [];
          for (const input of inputs) {
            const answer = await solanaRequest<{ signature: string }>('signAndSendTransaction', { transaction: toBase64(input.transaction!) });
            out.push({ signature: fromBase58(answer.signature) });
          }
          return out;
        },
      },
      'solana:signMessage': {
        version: '1.0.0',
        signMessage: async (...inputs: Input[]) => {
          const out: { signedMessage: Uint8Array; signature: Uint8Array }[] = [];
          for (const input of inputs) {
            const answer = await solanaRequest<{ signature: string }>('signMessage', { message: toBase64(input.message!) });
            out.push({ signedMessage: input.message!, signature: fromBase64(answer.signature) });
          }
          return out;
        },
      },
    },
  };
  Object.defineProperty(w, '__aeroSolanaWallet', { value: solanaWallet });
  const registerSolana = (api: { register?: (wallet: unknown) => unknown } | undefined) => {
    try {
      api?.register?.(solanaWallet);
    } catch {
      // the page's wallet list refused it
    }
  };
  try {
    w.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: registerSolana }));
  } catch {
    // no CustomEvent: only the app-ready way below
  }
  w.addEventListener('wallet-standard:app-ready', (event) => registerSolana((event as CustomEvent).detail));
})();

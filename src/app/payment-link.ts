// What a QR code, a link opened with the app or a pasted text means for the wallet: an address, a payment request
// (EIP-681 "ethereum:", Solana Pay "solana:"), a WalletConnect link or a web page. It only fills in a form: nothing is
// ever sent because of a link, and calls other than a plain transfer are refused.
import { getAddress, isAddress } from 'ethers';
import { isSolanaAddress } from '../solana/base.ts';

export type Scanned =
  | {
      kind: 'pay';
      family: 'evm' | 'solana';
      /** An address, or a name (alice.eth) that has to be looked up first. */
      to: string;
      name?: boolean;
      /** Chain id the request names; undefined: the user chooses. */
      chainId?: string;
      /** Token contract or mint; undefined: the gas coin (or the user's choice for a plain address). */
      token?: string;
      /** Amount in the smallest unit (EIP-681 names it so). */
      raw?: bigint;
      /** Amount in whole tokens (Solana Pay names it so). */
      amount?: string;
      /** What the request says about itself. Written by whoever made the code: never more than a hint. */
      label?: string;
      /** A plain address without a request around it. */
      plain?: boolean;
    }
  | { kind: 'walletconnect'; uri: string }
  | { kind: 'page'; url: string }
  /** The app's own shortcuts (long press on its icon). */
  | { kind: 'action'; action: AppAction }
  /** Looks like a seed phrase or a private key: the app says so and forgets it. */
  | { kind: 'secret' }
  | { kind: 'unknown'; reason: string };

export type AppAction = 'senden' | 'empfangen' | 'scannen' | 'tauschen';
const NAME = /^(?=.{4,255}$)(?:[\p{L}\p{N}_-]+\.)+[a-z]{2,}$/iu;
const MAX_LABEL = 80;

export function readLink(input: string): Scanned {
  const text = input.trim();
  if (!text) return { kind: 'unknown', reason: 'Da steht nichts.' };
  if (looksSecret(text)) return { kind: 'secret' };
  const uri = walletConnectOf(text);
  if (uri) return { kind: 'walletconnect', uri };
  const action = /^conanmoney:\/\/aktion\/(senden|empfangen|scannen|tauschen)\/?$/i.exec(text)?.[1];
  if (action) return { kind: 'action', action: action.toLowerCase() as AppAction };
  if (/^ethereum:/i.test(text)) return ethereumLink(text.slice('ethereum:'.length));
  if (/^solana:/i.test(text)) return solanaLink(text.slice('solana:'.length));
  if (/^0x[0-9a-f]{40}$/i.test(text)) {
    const to = checked(text);
    return to ? { kind: 'pay', family: 'evm', to, plain: true } : badChecksum();
  }
  if (isSolanaAddress(text)) return { kind: 'pay', family: 'solana', to: text, plain: true };
  if (/^https:\/\//i.test(text)) {
    try {
      return { kind: 'page', url: new URL(text).href };
    } catch {
      return { kind: 'unknown', reason: 'Der Link ist nicht lesbar.' };
    }
  }
  if (/^http:\/\//i.test(text)) return { kind: 'unknown', reason: 'Der Link ist nicht verschlüsselt (http). Die App öffnet nur https.' };
  if (NAME.test(text)) return { kind: 'pay', family: 'evm', to: text.toLowerCase(), name: true, plain: true };
  return { kind: 'unknown', reason: 'Das ist weder eine Adresse noch ein Zahlungslink, WalletConnect-Link oder eine Webseite.' };
}

/** "wc:…@2?…" itself, or wrapped in the link of a wallet (…/wc?uri=…). Version 1 is switched off for good. */
function walletConnectOf(text: string): string | undefined {
  if (/^wc:/i.test(text)) return text;
  const wrapped = /^(?:https:\/\/[^?#\s]+|[a-z][a-z0-9+.-]*:\/{0,2}[^?#\s]*)[?&]uri=([^&#\s]+)/i.exec(text)?.[1];
  if (!wrapped) return undefined;
  try {
    const uri = decodeURIComponent(wrapped);
    return /^wc:/i.test(uri) ? uri : undefined;
  } catch {
    return undefined;
  }
}

/** ethereum:[pay-]<address>[@chain][/function][?key=value…] (EIP-681). */
function ethereumLink(rest: string): Scanned {
  const match = /^(?:pay-)?([^@/?]+)(?:@(0x[0-9a-f]+|\d+))?(?:\/([^?]*))?(?:\?(.*))?$/i.exec(rest);
  if (!match) return { kind: 'unknown', reason: 'Der Zahlungslink ist nicht lesbar.' };
  const [, target, chain, call, query] = match;
  const params = new URLSearchParams(query ?? '');
  const chainId = chain === undefined ? undefined : BigInt(chain).toString();
  const whole = (value: string | null): bigint | undefined | null => {
    if (value === null) return undefined;
    return amountOf(value) ?? null;
  };
  const party = (value: string): { to: string; name?: boolean } | undefined => {
    if (/^0x/i.test(value)) {
      const to = checked(value);
      return to ? { to } : undefined;
    }
    return NAME.test(value) ? { to: value.toLowerCase(), name: true } : undefined;
  };
  if (call) {
    if (call !== 'transfer') return { kind: 'unknown', reason: `Der Link verlangt den Aufruf „${call.slice(0, 40)}“. Die App nimmt aus Links nur Überweisungen an.` };
    const token = /^0x/i.test(target!) ? checked(target!) : undefined;
    const receiver = party(params.get('address') ?? '');
    const raw = whole(params.get('uint256'));
    if (!token || !receiver || raw === null) return { kind: 'unknown', reason: 'Im Zahlungslink stimmt eine Adresse oder der Betrag nicht.' };
    if (receiver.to === token) return { kind: 'unknown', reason: 'Der Empfänger im Link ist der Token-Vertrag selbst: Dorthin gesendete Token wären verloren.' };
    return { kind: 'pay', family: 'evm', ...receiver, token, ...(chainId ? { chainId } : {}), ...(raw !== undefined ? { raw } : {}) };
  }
  const receiver = party(target!);
  const raw = whole(params.get('value'));
  if (!receiver) return /^0x[0-9a-f]{40}$/i.test(target!) ? badChecksum() : { kind: 'unknown', reason: 'Die Adresse im Zahlungslink stimmt nicht.' };
  if (raw === null) return { kind: 'unknown', reason: 'Der Betrag im Zahlungslink ist nicht lesbar.' };
  return { kind: 'pay', family: 'evm', ...receiver, ...(chainId ? { chainId } : {}), ...(raw !== undefined ? { raw } : {}), ...(!chainId && raw === undefined ? { plain: true } : {}) };
}

/** solana:<recipient>?amount=…&spl-token=…&label=… (Solana Pay). A link to a server that writes the transaction is refused. */
function solanaLink(rest: string): Scanned {
  const at = rest.indexOf('?');
  const target = at < 0 ? rest : rest.slice(0, at);
  if (/^https?(:|%3a)/i.test(target)) return { kind: 'unknown', reason: 'Dieser Code lässt eine fremde Seite die Transaktion schreiben. Das nimmt die App nicht an.' };
  if (!isSolanaAddress(target)) return { kind: 'unknown', reason: 'Die Solana-Adresse im Zahlungslink stimmt nicht.' };
  const params = new URLSearchParams(at < 0 ? '' : rest.slice(at + 1));
  const amount = params.get('amount') ?? undefined;
  if (amount !== undefined && !/^(0|[1-9]\d*)(\.\d+)?$/.test(amount)) return { kind: 'unknown', reason: 'Der Betrag im Zahlungslink ist nicht lesbar.' };
  const token = params.get('spl-token') ?? undefined;
  if (token !== undefined && !isSolanaAddress(token)) return { kind: 'unknown', reason: 'Die Token-Adresse im Zahlungslink stimmt nicht.' };
  const label = [params.get('label'), params.get('message')].filter(Boolean).join(': ').slice(0, MAX_LABEL);
  return {
    kind: 'pay',
    family: 'solana',
    to: target,
    ...(amount !== undefined ? { amount } : {}),
    ...(token ? { token } : {}),
    ...(label ? { label } : {}),
    ...(amount === undefined && !token ? { plain: true } : {}),
  };
}

/** "1000000", "1e6" or "2.014e18" as a whole number; undefined if it is none. */
function amountOf(value: string): bigint | undefined {
  const match = /^(\d+)(?:\.(\d+))?(?:e(\d{1,3}))?$/i.exec(value.trim());
  if (!match) return undefined;
  const fraction = match[2] ?? '';
  const power = Number(match[3] ?? 0);
  if (power > 80) return undefined;
  if (/[1-9]/.test(fraction.slice(power))) return undefined;
  return BigInt(match[1]! + fraction.slice(0, power).padEnd(power, '0'));
}

function checked(address: string): string | undefined {
  if (!isAddress(address)) return undefined;
  try {
    return getAddress(address);
  } catch {
    return undefined;
  }
}

function badChecksum(): Scanned {
  return { kind: 'unknown', reason: 'Die Prüfsumme der Adresse stimmt nicht (Groß- und Kleinschreibung): Ein Zeichen ist falsch.' };
}

/** 64 hexadecimal digits, or twelve and more plain words: a private key or a seed phrase, never an address. */
function looksSecret(text: string): boolean {
  if (/^(0x)?[0-9a-f]{64}$/i.test(text)) return true;
  const words = text.split(/\s+/);
  return words.length >= 12 && words.length <= 24 && words.every((word) => /^[a-z]{3,8}$/i.test(word));
}

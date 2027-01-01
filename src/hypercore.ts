// HyperCore, Hyperliquid's own chain under HyperEVM: the spot account of the wallet (balances, prices, order book,
// read over api.hyperliquid.xyz/info) and the actions the app signs and sends to api.hyperliquid.xyz/exchange:
//   - spotSend: a token to another account; HYPE sent to 0x2222…2222 goes to the same address on HyperEVM,
//   - order: a spot order (the swap on HyperCore; immediate-or-cancel with a price limit),
//   - evmUserModify: the wallet's transactions on HyperEVM in the small blocks (3 million gas, one a second) or the
//     big ones (30 million, one a minute).
// HYPE goes the other way, from HyperEVM to HyperCore, as a plain transfer to 0x2222…2222 on HyperEVM.
// Other tokens linked to an ERC-20 on HyperEVM (spotMeta: evmContract) go the same ways through their system address
// 0x20…<index>: an ERC-20 transfer to it on HyperEVM lands on HyperCore, a spotSend to it on HyperCore pays the ERC-20
// out on HyperEVM (seen on chain 19.12.2026: UBTC to 0x20…c5, ledger "spotTransfer" from the system address). USDC is
// Circle's: on HyperEVM it goes in through the CoreDepositWallet (approve, deposit(amount, dex)); a spotSend to
// 0x2000…0000 pays it out (a system transaction calls the CoreDepositWallet's transfer(user, amount)).
// usdClassTransfer moves USDC between the spot account and the perps account (user-signed, like spotSend).
// Two kinds of signature, as in Hyperliquid's Python SDK (hyperliquid/utils/signing.py), tested against its vectors:
// a transfer is EIP-712 data anyone can read in the wallet ("HyperliquidSignTransaction"); an order or the block
// switch ("L1 action") is signed as a hash of its MessagePack form (domain "Exchange", chain id 1337).
import { Signature, ZeroAddress, getAddress, keccak256, toUtf8Bytes } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { HL_INFO_URL } from './hyperliquid-funds.ts';
import { NoConnectionError } from './no-connection.ts';
import { sleep } from './timers.ts';

export const HL_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange';
/** HYPE sent here on HyperEVM lands on HyperCore, and HYPE sent here on HyperCore lands on HyperEVM (same address). */
export const HYPE_SYSTEM_ADDRESS = '0x2222222222222222222222222222222222222222';
export const HYPEREVM_ID = '999';
/** HYPE on HyperCore: token 150 with 8 decimals (2 for order sizes); 18 decimals on HyperEVM. */
export const HYPE_CORE = { name: 'HYPE', index: 150, tokenId: '0x0d01dc56dcaaca66ad901c959b4011ec', szDecimals: 2, weiDecimals: 8 } as const;
/** USDC, the quote token of most spot pairs. */
export const USDC_CORE_INDEX = 0;
/** Circle's USDC on HyperEVM (6 decimals) and its CoreDepositWallet (proxy; token() is this USDC). */
export const USDC_HYPEREVM = '0xb88339CB7199b77E23DB6E890353E22632Ba630f';
export const CORE_DEPOSIT_WALLET = '0x6B9E773128f453f5c2C60935Ee2DE2CBc5390A24';
/** destinationDex of CoreDepositWallet.deposit: the spot account (0 would be the perps account). */
export const SPOT_DEX = 4_294_967_295;
/** Fee HyperCore took for a transfer to HyperEVM (ledger of 19.12.2026: nativeTokenFee 0.00002 HYPE). */
export const EVM_TRANSFER_FEE_HYPE = 0.00002;
/** Spot pair n is asset 10000 + n in an order. */
export const SPOT_ASSET_OFFSET = 10_000;
/** HyperCore refuses orders worth less than 10 USDC. */
export const MIN_ORDER_USD = 10;
/** Taker fee of a spot order at the lowest volume tier (0.07 %), taken from what the order buys. */
export const SPOT_TAKER_FEE = 0.0007;
/** Prices have at most 5 significant figures and at most 8 decimals minus the token's size decimals. */
const PRICE_FIGURES = 5;
const SPOT_PRICE_DECIMALS = 8;
/** The chain id the app signs transfers with (any chain is fine for HyperCore; this is Arbitrum, as on its site). */
const SIGNATURE_CHAIN_ID = '0xa4b1';

// ------------------------------------------------------------------ MessagePack (only what actions contain)

/**
 * MessagePack of an action as Python's msgpack.packb writes it: maps in the order of their keys, the smallest form
 * of every integer, strings as str. Keys with the value undefined are left out.
 */
export function msgpack(value: unknown): Uint8Array {
  const out: number[] = [];
  const uint = (n: bigint, bytes: number) => {
    for (let i = bytes - 1; i >= 0; i--) out.push(Number((n >> BigInt(i * 8)) & 0xffn));
  };
  const write = (item: unknown): void => {
    if (item === null) {
      out.push(0xc0);
    } else if (typeof item === 'boolean') {
      out.push(item ? 0xc3 : 0xc2);
    } else if (typeof item === 'number' || typeof item === 'bigint') {
      if (typeof item === 'number' && !Number.isSafeInteger(item)) throw new Error(`MessagePack: keine ganze Zahl: ${item}`);
      const n = BigInt(item);
      if (n >= 0n) {
        if (n < 0x80n) out.push(Number(n));
        else if (n < 0x100n) (out.push(0xcc), uint(n, 1));
        else if (n < 0x10000n) (out.push(0xcd), uint(n, 2));
        else if (n < 0x100000000n) (out.push(0xce), uint(n, 4));
        else if (n < 1n << 64n) (out.push(0xcf), uint(n, 8));
        else throw new Error('MessagePack: Zahl zu groß');
      } else {
        if (n >= -32n) out.push(Number(n & 0xffn));
        else if (n >= -128n) (out.push(0xd0), uint(n & 0xffn, 1));
        else if (n >= -32768n) (out.push(0xd1), uint(n & 0xffffn, 2));
        else if (n >= -2147483648n) (out.push(0xd2), uint(n & 0xffffffffn, 4));
        else (out.push(0xd3), uint(n & 0xffffffffffffffffn, 8));
      }
    } else if (typeof item === 'string') {
      const bytes = toUtf8Bytes(item);
      const n = bytes.length;
      if (n < 32) out.push(0xa0 | n);
      else if (n < 0x100) out.push(0xd9, n);
      else if (n < 0x10000) (out.push(0xda), uint(BigInt(n), 2));
      else (out.push(0xdb), uint(BigInt(n), 4));
      out.push(...bytes);
    } else if (Array.isArray(item)) {
      const n = item.length;
      if (n < 16) out.push(0x90 | n);
      else if (n < 0x10000) (out.push(0xdc), uint(BigInt(n), 2));
      else (out.push(0xdd), uint(BigInt(n), 4));
      for (const entry of item) write(entry);
    } else if (typeof item === 'object') {
      const entries = Object.entries(item as Record<string, unknown>).filter(([, entry]) => entry !== undefined);
      const n = entries.length;
      if (n < 16) out.push(0x80 | n);
      else if (n < 0x10000) (out.push(0xde), uint(BigInt(n), 2));
      else (out.push(0xdf), uint(BigInt(n), 4));
      for (const [key, entry] of entries) {
        write(key);
        write(entry);
      }
    } else {
      throw new Error(`MessagePack: ${typeof item} geht nicht`);
    }
  };
  write(value);
  return Uint8Array.from(out);
}

// ------------------------------------------------------------------ signatures

/** What signs: the app's ethers Wallet (or a test key). */
export interface TypedDataSigner {
  signTypedData(domain: Record<string, unknown>, types: Record<string, { name: string; type: string }[]>, value: Record<string, unknown>): Promise<string>;
}

export interface HlSignature {
  r: string;
  s: string;
  v: number;
}

/** Hash of an L1 action: its MessagePack, the nonce (8 bytes), no vault (one zero byte). */
export function actionHash(action: Record<string, unknown>, nonce: number): string {
  const packed = msgpack(action);
  const data = new Uint8Array(packed.length + 9);
  data.set(packed, 0);
  let n = BigInt(nonce);
  for (let i = 7; i >= 0; i--) {
    data[packed.length + i] = Number(n & 0xffn);
    n >>= 8n;
  }
  data[packed.length + 8] = 0;
  return keccak256(data);
}

export const L1_DOMAIN = { name: 'Exchange', version: '1', chainId: 1337, verifyingContract: ZeroAddress };
export const AGENT_TYPES = { Agent: [{ name: 'source', type: 'string' }, { name: 'connectionId', type: 'bytes32' }] };

function split(signature: string): HlSignature {
  const sig = Signature.from(signature);
  return { r: sig.r, s: sig.s, v: sig.v };
}

/** Signature of an L1 action (order, block switch): "a" on mainnet, "b" on testnet. */
export async function signL1Action(signer: TypedDataSigner, action: Record<string, unknown>, nonce: number, mainnet = true): Promise<HlSignature> {
  const message = { source: mainnet ? 'a' : 'b', connectionId: actionHash(action, nonce) };
  return split(await signer.signTypedData(L1_DOMAIN, AGENT_TYPES, message));
}

/** Signature of a transfer and the like: the action itself as EIP-712 data (its chain id is signatureChainId). */
export async function signUserAction(
  signer: TypedDataSigner,
  action: Record<string, unknown> & { signatureChainId: string },
  primaryType: string,
  fields: { name: string; type: string }[],
): Promise<HlSignature> {
  const domain = { name: 'HyperliquidSignTransaction', version: '1', chainId: Number(BigInt(action.signatureChainId)), verifyingContract: ZeroAddress };
  return split(await signer.signTypedData(domain, { [primaryType]: fields }, action));
}

export const SPOT_SEND_FIELDS = [
  { name: 'hyperliquidChain', type: 'string' },
  { name: 'destination', type: 'string' },
  { name: 'token', type: 'string' },
  { name: 'amount', type: 'string' },
  { name: 'time', type: 'uint64' },
];

/** A token from HyperCore's spot account to `destination` (HYPE_SYSTEM_ADDRESS: the wallet's address on HyperEVM). */
export function spotSendAction(destination: string, token: { name: string; tokenId: string }, amount: string, time: number) {
  return {
    type: 'spotSend',
    signatureChainId: SIGNATURE_CHAIN_ID,
    hyperliquidChain: 'Mainnet',
    destination: getAddress(destination).toLowerCase(),
    token: `${token.name}:${token.tokenId}`,
    amount,
    time,
  };
}

/** A limit order immediate-or-cancel: what fills at once fills, the rest is dropped. */
export function orderAction(asset: number, isBuy: boolean, price: string, size: string) {
  return { type: 'order', orders: [{ a: asset, b: isBuy, p: price, s: size, r: false, t: { limit: { tif: 'Ioc' } } }], grouping: 'na' };
}

/** The wallet's transactions on HyperEVM in the big blocks (true) or the small ones. */
export function bigBlocksAction(on: boolean) {
  return { type: 'evmUserModify', usingBigBlocks: on };
}

/**
 * A page asks for the signature of an L1 action as a bare hash ("Agent", connectionId). Is it the block switch, signed
 * within the last seconds? Then: on or off. Undefined: another action, whose content nobody can read from the hash.
 */
export function blockSwitchOf(connectionId: string, now = Date.now(), windowMs = 15_000): boolean | undefined {
  const wanted = connectionId.toLowerCase();
  for (let nonce = now + 1000; nonce >= now - windowMs; nonce--) {
    for (const on of [true, false]) if (actionHash(bigBlocksAction(on), nonce) === wanted) return on;
  }
  return undefined;
}

/** Hyperliquid's answers in German where the app knows them. */
export function coreErrorText(error: string): string {
  if (/must deposit before performing actions|does not exist/i.test(error)) {
    return 'HyperCore kennt diese Wallet noch nicht: erst HYPE nach HyperCore bringen (Swap → Bridge).';
  }
  if (/insufficient (spot )?balance/i.test(error)) return 'Zu wenig Guthaben auf HyperCore.';
  if (/could not immediately match/i.test(error)) return 'Kein Angebot im Orderbuch innerhalb der Slippage: nichts getauscht.';
  if (/minimum value of \$?10/i.test(error)) return `HyperCore nimmt Orders erst ab ${MIN_ORDER_USD} $.`;
  if (/insufficient margin/i.test(error)) return 'Zu wenig freie Marge im Perps-Konto.';
  if (/reduce only order would increase position/i.test(error)) return 'Die Position ist schon kleiner oder geschlossen.';
  return `HyperCore: ${error}`;
}

let lastNonce = 0;

/** Nonces of HyperCore: the time in ms, never twice (the Bridge card and the bots sign with the same wallet). */
export function coreNonce(): number {
  lastNonce = Math.max(Date.now(), lastNonce + 1);
  return lastNonce;
}

/** The request to /exchange. */
export function exchangeBody(action: Record<string, unknown>, nonce: number, signature: HlSignature): string {
  return JSON.stringify({ action, nonce, signature, vaultAddress: null, expiresAfter: null });
}

/**
 * Answer of /exchange: the data of an accepted action, or the reason HyperCore gives. Anything else says nothing about the
 * action (it may well have been carried out) and throws like an answer that never came: never a refusal.
 */
export function parseExchange(body: unknown): { ok: true; data: unknown } | { ok: false; error: string } {
  const answer = body as { status?: unknown; response?: unknown };
  if (answer?.status === 'ok') return { ok: true, data: (answer.response as { data?: unknown } | undefined)?.data };
  if (answer?.status !== 'err') throw new NoConnectionError('HyperCore: unerwartete Antwort zum Auftrag');
  return { ok: false, error: typeof answer.response === 'string' && answer.response ? answer.response : 'abgelehnt, ohne einen Grund zu nennen' };
}

/** What went wrong on HyperCore, in words for the user. */
export class HyperCoreError extends Error {}

/** An action went through, but what the exchange said to it got lost. */
export const ANSWER_LOST = Symbol('answer lost');

/**
 * Sends a signed action. An answer that does not come says nothing about the action: the same one is offered again (the
 * exchange takes each number, `nonce`, only once) until somebody answers. "Number used already" then means that the
 * first try went through: `ANSWER_LOST`. `call` throws where there is no answer; `clear(error)`: it surely was not taken.
 */
export async function sendAction(call: () => Promise<unknown>, clear: (error: unknown) => boolean, tries = 4): Promise<unknown> {
  for (let round = 1, unclear = false; ; round++) {
    if (round > 1) await sleep(2_000);
    let answer: ReturnType<typeof parseExchange>;
    try {
      answer = parseExchange(await call());
    } catch (error) {
      if (!unclear && clear(error)) throw error;
      unclear = true;
      if (round < tries) continue;
      throw new HyperCoreError('Keine Bestätigung von HyperCore: Ob der Auftrag ankam, ist unklar. Sieh erst in deinem Guthaben nach, bevor du ihn noch einmal gibst.');
    }
    if (answer.ok) return answer.data;
    if (unclear && /nonce/i.test(answer.error)) return ANSWER_LOST;
    throw new HyperCoreError(coreErrorText(answer.error));
  }
}

/**
 * What happened to an order: filled (amount of the base token, average price), waiting in the book, or the reason it was
 * refused. `lost`: it was taken, but the answer does not say what became of it: never a refusal, only the account tells.
 */
export interface OrderOutcome {
  filled?: { size: number; avgPx: number; oid?: number };
  resting?: { oid?: number };
  error?: string;
  lost?: true;
}

/** One entry of the "statuses" HyperCore answers orders with. */
export function orderOutcome(status: unknown): OrderOutcome {
  if (!status) return { error: 'keine Antwort zur Order', lost: true };
  if (typeof status === 'string') return status === 'success' ? {} : { error: status };
  const { error, filled, resting } = status as { error?: unknown; filled?: { totalSz?: string; avgPx?: string; oid?: number }; resting?: { oid?: number } };
  if (typeof error === 'string') return { error };
  if (filled) {
    const [size, avgPx] = [Number(filled.totalSz), Number(filled.avgPx)];
    return size > 0 && avgPx > 0 && Number.isFinite(size * avgPx) ? { filled: { size, avgPx, oid: filled.oid } } : { error: 'keine Zahlen zur Order', lost: true };
  }
  return resting ? { resting: { oid: resting.oid } } : { error: 'unerwartete Antwort zur Order', lost: true };
}

/** What happened to the only order of an action. */
export function parseOrderResult(data: unknown): OrderOutcome {
  return orderOutcome((data as { statuses?: unknown[] } | undefined)?.statuses?.[0]);
}

// ------------------------------------------------------------------ numbers as HyperCore writes them

/** A number as HyperCore reads it: at most `decimals` decimals, no trailing zeros ("0.5", "63.78", "12"). */
export function wireNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value) || value < 0) throw new Error(`Ungültige Zahl: ${value}`);
  const fixed = value.toFixed(Math.max(0, Math.min(decimals, 20)));
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

/** Rounded down to `decimals` decimals (an amount the wallet has, a size it can pay for). */
export function floorTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const scaled = value * factor;
  // the float error of the product grows with it: 269.20255 has 26920254.999999996 hundred-thousandths
  return Math.floor(scaled + Math.min(0.01, Math.max(1e-9, Math.abs(scaled) * 4.5e-16))) / factor;
}

/** A limit price HyperCore takes: 5 significant figures (whole numbers always), at most 8 − size decimals. */
export function spotPrice(value: number, szDecimals: number): string {
  if (!(value > 0)) throw new Error('Kein Preis');
  const decimals = Math.max(0, SPOT_PRICE_DECIMALS - szDecimals);
  const figures = value >= 10 ** PRICE_FIGURES ? Math.round(value) : Number(value.toPrecision(PRICE_FIGURES));
  const rounded = Number(figures.toFixed(decimals));
  if (!(rounded > 0)) throw new Error('Preis zu klein für HyperCore');
  return wireNumber(rounded, decimals);
}

// ------------------------------------------------------------------ reading

export function infoRequest(body: Record<string, unknown>): { method: 'POST'; url: string; body: string; headers: Record<string, string> } {
  return { method: 'POST', url: HL_INFO_URL, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
}

export function exchangeRequest(body: string): { method: 'POST'; url: string; body: string; headers: Record<string, string> } {
  return { method: 'POST', url: HL_EXCHANGE_URL, body, headers: { 'content-type': 'application/json' } };
}

export interface CoreToken {
  name: string;
  /** Index on HyperCore (HYPE 150, USDC 0). */
  index: number;
  tokenId: string;
  /** Decimals of an order size. */
  szDecimals: number;
  /** Decimals of a balance. */
  weiDecimals: number;
  fullName?: string;
  /** The linked token on HyperEVM, if any. */
  evmAddress?: string;
  /** Its decimals on HyperEVM are weiDecimals plus this (evm_extra_wei_decimals; USDC −2, UETH 9). */
  evmExtraDecimals?: number;
}

export interface CorePair {
  /** "@107" (HYPE/USDC) or "PURR/USDC": how the order book is asked for. */
  coin: string;
  /** Pair index: the asset of an order is 10000 + index. */
  index: number;
  base: number;
  quote: number;
  /** Price of the base in the quote token (middle of the book, else the mark price). */
  price?: number;
  /** Traded value of the last day in the quote token. */
  dayVolume: number;
}

export interface CoreMarket {
  tokens: Map<number, CoreToken>;
  pairs: CorePair[];
}

/** HyperCore's tokens and spot pairs with their prices (answer of spotMetaAndAssetCtxs). */
export function parseSpotMarket(body: unknown): CoreMarket {
  if (!Array.isArray(body) || body.length < 2) throw new Error('HyperCore: unerwartete Antwort (spotMetaAndAssetCtxs)');
  const meta = body[0] as { tokens?: unknown; universe?: unknown } | null;
  // (one entry that is broken costs that token or pair, not the whole market)
  const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((entry) => entry !== null && typeof entry === 'object') : []);
  const whole = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 36 ? value : undefined);
  const contexts = new Map<string, Record<string, unknown>>();
  for (const context of list(body[1])) if (typeof context.coin === 'string') contexts.set(context.coin, context);
  const tokens = new Map<number, CoreToken>();
  for (const token of list(meta?.tokens)) {
    if (typeof token.name !== 'string' || typeof token.index !== 'number' || typeof token.tokenId !== 'string') continue;
    // amounts are cut to these: without them nothing of the token can be sent or traded
    const [szDecimals, weiDecimals] = [whole(token.szDecimals ?? 0), whole(token.weiDecimals ?? 8)];
    if (szDecimals === undefined || weiDecimals === undefined) continue;
    const evm = token.evmContract as { address?: string; evm_extra_wei_decimals?: unknown } | null | undefined;
    tokens.set(token.index, {
      name: token.name,
      index: token.index,
      tokenId: token.tokenId,
      szDecimals,
      weiDecimals,
      fullName: typeof token.fullName === 'string' ? token.fullName : undefined,
      evmAddress: typeof evm?.address === 'string' ? evm.address : undefined,
      evmExtraDecimals: typeof evm?.evm_extra_wei_decimals === 'number' ? evm.evm_extra_wei_decimals : undefined,
    });
  }
  const pairs: CorePair[] = [];
  for (const pair of list(meta?.universe)) {
    if (typeof pair.name !== 'string' || typeof pair.index !== 'number' || !Array.isArray(pair.tokens) || pair.tokens.length !== 2) continue;
    const [base, quote] = pair.tokens as unknown[];
    if (typeof base !== 'number' || typeof quote !== 'number') continue;
    const context = contexts.get(pair.name);
    const price = positive(context?.midPx) ?? positive(context?.markPx);
    pairs.push({ coin: pair.name, index: pair.index, base, quote, price, dayVolume: positive(context?.dayNtlVlm) ?? 0 });
  }
  return { tokens, pairs };
}

function positive(value: unknown): number | undefined {
  const n = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Stablecoins worth a dollar on HyperCore (for the value of the pairs quoted in them). */
const DOLLAR_NAMES = new Set(['USDC', 'USDT0', 'USDH', 'USDE', 'USDHL']);

/** Dollar price of a token: 1 for a stablecoin, else from its most traded pair against one (USDC first). */
export function tokenUsd(market: CoreMarket, index: number): number | undefined {
  const token = market.tokens.get(index);
  if (!token) return undefined;
  if (index === USDC_CORE_INDEX || DOLLAR_NAMES.has(token.name.toUpperCase())) return 1;
  const quoted = market.pairs
    .filter((pair) => pair.base === index && pair.price !== undefined && (pair.quote === USDC_CORE_INDEX || DOLLAR_NAMES.has(market.tokens.get(pair.quote)?.name.toUpperCase() ?? '')))
    .sort((a, b) => Number(b.quote === USDC_CORE_INDEX) - Number(a.quote === USDC_CORE_INDEX) || b.dayVolume - a.dayVolume);
  return quoted[0]?.price;
}

export interface CoreBalance {
  token: number;
  coin: string;
  /** Whole tokens as HyperCore writes them ("0.08421992"). */
  total: string;
  /** Held by open orders. */
  hold: string;
}

/** Balances of the spot account (answer of spotClearinghouseState); empty for an account HyperCore does not know. */
export function parseSpotBalances(body: unknown): CoreBalance[] {
  const balances = (body as { balances?: unknown } | null)?.balances;
  if (!Array.isArray(balances)) {
    if (body === null) return [];
    throw new Error('HyperCore: unerwartete Antwort (spotClearinghouseState)');
  }
  return balances.flatMap((raw) => {
    const entry = (raw ?? {}) as Record<string, unknown>;
    if (typeof entry.coin !== 'string' || typeof entry.token !== 'number' || typeof entry.total !== 'string') return [];
    return [{ token: entry.token, coin: entry.coin, total: entry.total, hold: typeof entry.hold === 'string' ? entry.hold : '0' }];
  });
}

export interface BookLevel {
  px: number;
  sz: number;
}

/** The order book of a pair (answer of l2Book): bids from the highest, asks from the lowest. */
export function parseBook(body: unknown): { bids: BookLevel[]; asks: BookLevel[] } {
  const levels = (body as { levels?: unknown } | null)?.levels;
  if (!Array.isArray(levels) || levels.length !== 2) throw new Error('HyperCore: unerwartete Antwort (l2Book)');
  const side = (list: unknown) =>
    (Array.isArray(list) ? list : []).flatMap((raw) => {
      const level = (raw ?? {}) as { px?: unknown; sz?: unknown };
      const px = positive(level.px);
      const sz = positive(level.sz);
      return px !== undefined && sz !== undefined ? [{ px, sz }] : [];
    });
  return { bids: side(levels[0]), asks: side(levels[1]) };
}

// ------------------------------------------------------------------ swap on HyperCore

export interface CoreSwapPlan {
  pair: CorePair;
  /** 10000 + pair index. */
  asset: number;
  isBuy: boolean;
  /** Size of the base token as sent ("1.25"). */
  size: string;
  /** Price limit as sent: no fill beyond it. */
  limitPx: string;
  /** Average price the book gives now. */
  avgPx: number;
  /** What is paid at the average price (whole tokens of the token paid with). */
  pay: number;
  /** What arrives at the average price, after the fee (whole tokens). */
  receive: number;
  /** At least this arrives (at the limit price, after the fee); less fills nothing. */
  minReceive: number;
  /** Difference of the average to the middle of the book, in percent. */
  impactPercent: number;
  /** Dollar value of the order. */
  usd?: number;
}

export class CoreSwapError extends Error {}

/** The most traded pair of these two tokens, either way round. */
export function findPair(market: CoreMarket, a: number, b: number): CorePair | undefined {
  return market.pairs
    .filter((pair) => (pair.base === a && pair.quote === b) || (pair.base === b && pair.quote === a))
    .sort((x, y) => y.dayVolume - x.dayVolume)[0];
}

/** Tokens the wallet can get for `pay` on HyperCore: the other side of every pair with a price. */
export function swapTargets(market: CoreMarket, pay: number): CoreToken[] {
  const out = new Map<number, CoreToken>();
  for (const pair of market.pairs) {
    if (pair.price === undefined) continue;
    const other = pair.base === pay ? pair.quote : pair.quote === pay ? pair.base : undefined;
    const token = other === undefined ? undefined : market.tokens.get(other);
    if (token && !out.has(token.index)) out.set(token.index, token);
  }
  return [...out.values()];
}

/**
 * The order for paying `amount` of token `pay` to get token `receive`: a sell of the base (the size is the amount)
 * or a buy of it (the size is what the amount buys up to the limit price). The limit lies `slippagePercent` beyond
 * the last level of the book the order needs now; the order fills at once up to it or not at all.
 */
export function planCoreSwap(
  market: CoreMarket,
  book: { bids: BookLevel[]; asks: BookLevel[] },
  pay: number,
  receive: number,
  amount: number,
  slippagePercent: number,
): CoreSwapPlan {
  const pair = findPair(market, pay, receive);
  if (!pair) throw new CoreSwapError('Auf HyperCore gibt es kein Paar dieser beiden Token.');
  const base = market.tokens.get(pair.base);
  if (!base) throw new CoreSwapError('Token des Paars unbekannt.');
  if (!(amount > 0)) throw new CoreSwapError('Bitte einen Betrag eingeben.');
  const isBuy = pay === pair.quote;
  const slip = slippagePercent / 100;
  const levels = isBuy ? book.asks : book.bids;
  const best = levels[0]?.px;
  if (best === undefined) throw new CoreSwapError('Das Orderbuch ist leer.');
  const mid = book.bids[0] && book.asks[0] ? (book.bids[0].px + book.asks[0].px) / 2 : best;
  let size = 0;
  let quote = 0;
  let worst = best;
  if (isBuy) {
    // spend the quote token level by level
    let left = amount;
    for (const level of levels) {
      if (left <= 0) break;
      const take = Math.min(level.sz, left / level.px);
      size += take;
      quote += take * level.px;
      left -= take * level.px;
      worst = level.px;
    }
    if (left > amount * 1e-9) throw new CoreSwapError('Das Orderbuch ist zu dünn für diesen Betrag.');
  } else {
    let left = floorTo(amount, base.szDecimals);
    for (const level of levels) {
      if (left <= 0) break;
      const take = Math.min(level.sz, left);
      size += take;
      quote += take * level.px;
      left -= take;
      worst = level.px;
    }
    if (left > 1e-12) throw new CoreSwapError('Das Orderbuch ist zu dünn für diesen Betrag.');
  }
  const limit = Number(spotPrice(isBuy ? worst * (1 + slip) : worst * (1 - slip), base.szDecimals));
  // a buy may not cost more than the amount even at the limit price: the size is cut to what the limit allows
  const sizeSent = floorTo(isBuy ? Math.min(size, amount / limit) : size, base.szDecimals);
  if (!(sizeSent > 0)) throw new CoreSwapError(`Zu wenig: die kleinste Menge ist ${wireNumber(10 ** -base.szDecimals, base.szDecimals)} ${base.name}.`);
  const avgPx = quote / size;
  const quoteUsd = tokenUsd(market, pair.quote);
  const usd = quoteUsd !== undefined ? sizeSent * avgPx * quoteUsd : undefined;
  const plan: CoreSwapPlan = {
    pair,
    asset: SPOT_ASSET_OFFSET + pair.index,
    isBuy,
    size: wireNumber(sizeSent, base.szDecimals),
    limitPx: spotPrice(limit, base.szDecimals),
    avgPx,
    pay: isBuy ? sizeSent * avgPx : sizeSent,
    receive: (isBuy ? sizeSent : sizeSent * avgPx) * (1 - SPOT_TAKER_FEE),
    minReceive: (isBuy ? sizeSent : sizeSent * limit) * (1 - SPOT_TAKER_FEE),
    impactPercent: (Math.abs(avgPx - mid) / mid) * 100,
    usd,
  };
  if (usd !== undefined && usd < MIN_ORDER_USD) {
    throw new CoreSwapError(`HyperCore nimmt Orders erst ab ${MIN_ORDER_USD} $ (diese: ${usd.toFixed(2).replace('.', ',')} $).`);
  }
  return plan;
}

/** A HYPE amount for HyperCore: at most 8 decimals (HyperCore keeps no more), as a string for spotSend. */
export function hypeCoreAmount(wei: bigint): string {
  const units = wei / 10n ** 10n; // 18 → 8 decimals
  const whole = units / 10n ** 8n;
  const fraction = (units % 10n ** 8n).toString().padStart(8, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

// ------------------------------------------------------------------ tokens between HyperEVM and HyperCore

/** Where a token crosses between HyperEVM and HyperCore: 0x2222…2222 for HYPE, else 0x20 followed by its index. */
export function systemAddress(index: number): string {
  if (index === HYPE_CORE.index) return HYPE_SYSTEM_ADDRESS;
  return getAddress(`0x20${index.toString(16).padStart(38, '0')}`);
}

/** A token that can cross: on HyperEVM at `evm` with `evmDecimals`, on HyperCore with `coreDecimals`. */
export interface BridgeToken {
  index: number;
  name: string;
  tokenId: string;
  /** The ERC-20 on HyperEVM; undefined for HYPE (the gas coin). */
  evm?: string;
  evmDecimals: number;
  coreDecimals: number;
}

export const HYPE_BRIDGE: BridgeToken = { index: HYPE_CORE.index, name: 'HYPE', tokenId: HYPE_CORE.tokenId, evmDecimals: 18, coreDecimals: HYPE_CORE.weiDecimals };

/** The token as it crosses; undefined for a HyperCore token without an ERC-20 on HyperEVM. USDC is Circle's. */
export function bridgeToken(token: CoreToken): BridgeToken | undefined {
  if (token.index === HYPE_CORE.index) return HYPE_BRIDGE;
  if (token.index === USDC_CORE_INDEX) return { index: 0, name: 'USDC', tokenId: token.tokenId, evm: getAddress(USDC_HYPEREVM), evmDecimals: 6, coreDecimals: token.weiDecimals };
  if (!token.evmAddress || token.evmExtraDecimals === undefined) return undefined;
  const evmDecimals = token.weiDecimals + token.evmExtraDecimals;
  if (evmDecimals < 0 || evmDecimals > 36) return undefined;
  return { index: token.index, name: token.name, tokenId: token.tokenId, evm: getAddress(token.evmAddress), evmDecimals, coreDecimals: token.weiDecimals };
}

/**
 * What of `wei` (HyperEVM units) arrives on HyperCore without a remainder: HyperCore keeps coreDecimals, a token with
 * more decimals on HyperEVM crosses only in whole HyperCore units (the rest stays on HyperEVM).
 */
export function crossingWei(token: BridgeToken, wei: bigint): bigint {
  const extra = token.evmDecimals - token.coreDecimals;
  if (extra <= 0) return wei;
  const unit = 10n ** BigInt(extra);
  return (wei / unit) * unit;
}

/** HyperEVM units as HyperCore writes the amount ("0.0225", "12"): at most the decimals both sides keep. */
export function coreAmountOf(token: BridgeToken, wei: bigint): string {
  const decimals = Math.min(token.evmDecimals, token.coreDecimals);
  const cut = 10n ** BigInt(token.evmDecimals - decimals);
  const units = wei / cut;
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const fraction = decimals > 0 ? (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '') : '';
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** A HyperCore amount (whole tokens) as it lands on HyperEVM: cut to the decimals both sides keep. */
export function coreAmountToEvm(token: BridgeToken, amount: number): string {
  return wireNumber(floorTo(amount, Math.min(token.evmDecimals, token.coreDecimals, 8)), Math.min(token.evmDecimals, token.coreDecimals, 8));
}

const erc20Iface = lazyInterface(['function transfer(address to, uint256 amount) returns (bool)']);
const depositIface = lazyInterface(['function deposit(uint256 amount, uint32 destinationDex)']);

/** HyperEVM → HyperCore: the ERC-20 transfer to the token's system address. */
export function toCoreTransferData(token: BridgeToken, wei: bigint): string {
  return erc20Iface.encodeFunctionData('transfer', [systemAddress(token.index), wei]);
}

/** HyperEVM → HyperCore for USDC: CoreDepositWallet.deposit into the spot account (after an approval of the amount). */
export function usdcDepositData(wei: bigint, destinationDex = SPOT_DEX): string {
  return depositIface.encodeFunctionData('deposit', [wei, destinationDex]);
}

// ------------------------------------------------------------------ the perps account

export const USD_CLASS_TRANSFER_FIELDS = [
  { name: 'hyperliquidChain', type: 'string' },
  { name: 'amount', type: 'string' },
  { name: 'toPerp', type: 'bool' },
  { name: 'nonce', type: 'uint64' },
];

/** USDC between the spot account and the perps account (toPerp: spot → perps). */
export function usdClassTransferAction(amount: string, toPerp: boolean, nonce: number) {
  return { type: 'usdClassTransfer', signatureChainId: SIGNATURE_CHAIN_ID, hyperliquidChain: 'Mainnet', amount, toPerp, nonce };
}

export interface PerpAccount {
  /** Value of the perps account in USDC (with the open positions' profit or loss). */
  accountValue: number;
  /** USDC that can leave it now. */
  withdrawable: number;
  /** Open positions (the app trades none; shown so that nothing is moved blindly). */
  positions: number;
}

/** The perps account (answer of clearinghouseState); zero for an account HyperCore does not know. */
export function parsePerpAccount(body: unknown): PerpAccount {
  if (body === null) return { accountValue: 0, withdrawable: 0, positions: 0 };
  const state = body as { marginSummary?: { accountValue?: unknown }; withdrawable?: unknown; assetPositions?: unknown };
  if (!state || typeof state !== 'object' || !state.marginSummary) throw new Error('HyperCore: unerwartete Antwort (clearinghouseState)');
  const number = (value: unknown) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  return {
    accountValue: number(state.marginSummary.accountValue),
    withdrawable: number(state.withdrawable),
    positions: Array.isArray(state.assetPositions) ? state.assetPositions.length : 0,
  };
}

// ------------------------------------------------------------------ HLP, the vault of the exchange itself

/** Hyperliquidity Provider: the exchange's own market maker, anyone can deposit USDC (4 days locked after a deposit). */
export const HLP_VAULT = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';
export const HLP_LOCK_DAYS = 4;

/** USDC between the perps account and a vault (an L1 action; `usd` in millionths). */
export function vaultTransferAction(vaultAddress: string, isDeposit: boolean, usd: number) {
  return { type: 'vaultTransfer', vaultAddress, isDeposit, usd: Math.floor(usd * 1e6 + Math.max(1e-6, usd * 1e-9)) };
}

export interface VaultEquity {
  vault: string;
  /** USDC the share is worth. */
  equity: number;
  /** Withdrawing works from then on (ms). */
  lockedUntil?: number;
}

/** The account's vault deposits (answer of userVaultEquities). */
export function parseVaultEquities(body: unknown): VaultEquity[] {
  if (body === null) return [];
  if (!Array.isArray(body)) throw new Error('HyperCore: unerwartete Antwort (userVaultEquities)');
  const out: VaultEquity[] = [];
  for (const entry of body as { vaultAddress?: unknown; equity?: unknown; lockedUntilTimestamp?: unknown }[]) {
    const equity = Number(entry?.equity);
    if (typeof entry?.vaultAddress !== 'string' || !(equity > 0)) continue;
    const until = Number(entry.lockedUntilTimestamp);
    out.push({ vault: entry.vaultAddress.toLowerCase(), equity, lockedUntil: until > 0 ? until : undefined });
  }
  return out;
}

export interface VaultRecord {
  /** Dollars in the vault. */
  tvl: number;
  /** Return of the last 30 days as a yearly rate (0.08 = 8 %), and of the last 12 months. */
  month?: number;
  year?: number;
  /** Deepest fall within the last 12 months (0.03 = 3 %), from the exchange's points about 12 days apart. */
  fall?: number;
  /** What the own deposit has earned so far. */
  profit?: number;
  open: boolean;
}

type Series = [number, number][];

/** The index of a vault from its profit and its size, without deposits and withdrawals: one factor per step since `from`. */
function vaultSteps(value: Series, pnl: Series, from: number): { days: number; factor: number }[] {
  const out: { days: number; factor: number }[] = [];
  for (let i = 1; i < value.length && i < pnl.length; i++) {
    if (value[i]![0] < from) continue;
    const base = (value[i - 1]![1] + value[i]![1]) / 2;
    if (!(base > 0)) continue;
    out.push({ days: (value[i]![0] - value[i - 1]![0]) / 86_400_000, factor: 1 + (pnl[i]![1] - pnl[i - 1]![1]) / base });
  }
  return out;
}

/** A vault's record (answer of vaultDetails, with `user` also the own profit). */
export function parseVaultRecord(body: unknown, now = Date.now()): VaultRecord {
  const vault = body as { portfolio?: unknown; allowDeposits?: unknown; isClosed?: unknown; followerState?: { allTimePnl?: unknown } | null };
  if (!vault || typeof vault !== 'object' || !Array.isArray(vault.portfolio)) throw new Error('HyperCore: unerwartete Antwort (vaultDetails)');
  const series = (name: string, key: 'accountValueHistory' | 'pnlHistory'): Series => {
    const entry = (vault.portfolio as [string, Record<string, unknown>][]).find((row) => row?.[0] === name)?.[1]?.[key];
    if (!Array.isArray(entry)) return [];
    return (entry as unknown[])
      .filter((point): point is [unknown, unknown] => Array.isArray(point))
      .map(([t, v]): [number, number] => [Number(t), Number(v)])
      .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
  };
  const rate = (steps: { days: number; factor: number }[]): number | undefined => {
    const days = steps.reduce((sum, step) => sum + step.days, 0);
    const yearly = days < 14 ? Number.NaN : steps.reduce((all, step) => all * step.factor, 1) ** (365 / days) - 1;
    return Number.isFinite(yearly) ? yearly : undefined;
  };
  const value = series('allTime', 'accountValueHistory');
  const year = vaultSteps(value, series('allTime', 'pnlHistory'), now - 365 * 86_400_000);
  let index = 1;
  let peak = 1;
  let fall = 0;
  for (const step of year) {
    index *= step.factor;
    peak = Math.max(peak, index);
    fall = Math.max(fall, 1 - index / peak);
  }
  const profit = Number(vault.followerState?.allTimePnl);
  return {
    tvl: value[value.length - 1]?.[1] ?? 0,
    month: rate(vaultSteps(series('month', 'accountValueHistory'), series('month', 'pnlHistory'), 0)),
    year: year.reduce((sum, step) => sum + step.days, 0) > 300 ? rate(year) : undefined,
    fall: year.length > 0 ? fall : undefined,
    profit: vault.followerState && Number.isFinite(profit) ? profit : undefined,
    open: vault.allowDeposits !== false && vault.isClosed !== true,
  };
}

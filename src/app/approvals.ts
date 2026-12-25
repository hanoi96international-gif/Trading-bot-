// What contracts may take from the wallet: token allowances (also through Uniswap's Permit2) and approvals for all
// positions of a DEX. The public RPCs do not list approvals of the past (they want a token's address and only a few
// blocks), so the app asks for each token of the wallet at each contract it knows: those of the DEXes and routers, the
// ones a page in the app's browser asked for (noted when they are signed), and one the user types.
import { Contract, type Provider, getAddress, isAddress } from 'ethers';
import { ERC20_ABI, PERMIT2_ABI } from '../abis.ts';
import { isDefinite } from '../apr.ts';
import { DEXES, PERMIT2 } from '../dexes.ts';
import { lazyInterface } from '../lazy-interface.ts';
import { KYBER_ROUTER } from './aggregator.ts';
import type { KeyValueStorage } from './platform.ts';
import { VELORA_AUGUSTUS } from './velora.ts';

/** From here on an allowance counts as unlimited (Permit2 has 160 bits, some pages ask for 2^128 or half of all). */
export const UNLIMITED_FROM = 2n ** 127n;
/** Storage entry of the contracts approved in the browser (also in the backup: no RPC lists them). */
export const APPROVALS_KEY = 'freigaben';
const MAX_NOTES = 300;

const erc20 = lazyInterface(ERC20_ABI);
const permit2 = lazyInterface(PERMIT2_ABI);
const NFT_ABI = ['function isApprovedForAll(address owner, address operator) view returns (bool)', 'function setApprovalForAll(address operator, bool approved)'];
const nft = lazyInterface(NFT_ABI);
const raising = lazyInterface(['function increaseAllowance(address spender, uint256 addedValue) returns (bool)']);

export interface Approval {
  chainId: string;
  /** token: ERC-20 allowance; permit2: what Permit2 may pass on to `spender`; positions: all NFTs of `token`. */
  kind: 'token' | 'permit2' | 'positions';
  token: string;
  spender: string;
  /** Raw; unset for positions. */
  amount?: bigint;
  /** Permit2: until then (seconds). */
  expires?: number;
}

/** A contract the wallet approved over the app's browser. */
export interface ApprovalNote {
  chainId: string;
  token: string;
  spender: string;
  kind: Approval['kind'];
  at: number;
}

export class ApprovalNotes {
  constructor(private readonly storage: KeyValueStorage) {}

  list(): ApprovalNote[] {
    try {
      const list = JSON.parse(this.storage.get(APPROVALS_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? (list as ApprovalNote[]).filter((note) => note && isAddress(note.token) && isAddress(note.spender)) : [];
    } catch {
      return [];
    }
  }

  add(note: ApprovalNote): void {
    if (!isAddress(note.token) || !isAddress(note.spender)) return;
    const entry = { ...note, token: getAddress(note.token), spender: getAddress(note.spender) };
    const rest = this.list().filter((other) => !(other.chainId === entry.chainId && other.token === entry.token && other.spender === entry.spender && other.kind === entry.kind));
    this.storage.set(APPROVALS_KEY, JSON.stringify([entry, ...rest].slice(0, MAX_NOTES)));
  }

  clear(): void {
    this.storage.remove(APPROVALS_KEY);
  }
}

/** The approvals a transaction gives (approve of a token or of Permit2, setApprovalForAll); undefined: none. */
export function approvalIn(to: string, data: string): Pick<ApprovalNote, 'token' | 'spender' | 'kind'> | undefined {
  const parse = (iface: { parseTransaction(tx: { data: string }): { name: string; args: { [index: number]: unknown } } | null }) => {
    try {
      return iface.parseTransaction({ data });
    } catch {
      return null;
    }
  };
  if (to.toLowerCase() === PERMIT2.toLowerCase()) {
    const call = parse(permit2);
    return call?.name === 'approve' ? { kind: 'permit2', token: String(call.args[0]), spender: String(call.args[1]) } : undefined;
  }
  const all = parse(nft);
  if (all?.name === 'setApprovalForAll') return all.args[1] ? { kind: 'positions', token: to, spender: String(all.args[0]) } : undefined;
  // (an allowance raised instead of set: not in the usual ABI, but it is one)
  const raised = parse(raising);
  if (raised) return { kind: 'token', token: to, spender: String(raised.args[0]) };
  const call = parse(erc20);
  return call?.name === 'approve' ? { kind: 'token', token: to, spender: String(call.args[0]) } : undefined;
}

/** Contracts the app knows on a chain, by address: DEXes' position managers and routers, Permit2, aggregators. */
export function knownSpenders(chainId: string): Map<string, string> {
  const names = new Map<string, string>();
  const add = (address: string | undefined, name: string) => {
    if (address && isAddress(address) && !/^0x0+$/.test(address) && !names.has(getAddress(address))) names.set(getAddress(address), name);
  };
  add(PERMIT2, 'Permit2 (Uniswap)');
  for (const dex of Object.values(DEXES)) {
    const contracts = dex.chains[chainId];
    if (!contracts) continue;
    add(contracts.positionManager, `${dex.name}, Positionen`);
    add(contracts.swapRouter, `${dex.name}, Tausch`);
  }
  add(KYBER_ROUTER, 'KyberSwap');
  add(VELORA_AUGUSTUS, 'Velora');
  return names;
}

export interface ApprovalScan {
  chainId: string;
  owner: string;
  /** Tokens (addresses) to ask about. */
  tokens: readonly string[];
  notes?: readonly ApprovalNote[];
  /** Another contract to ask about (typed by the user), or vaults the app deposited into. */
  extra?: readonly string[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Open approvals of the wallet on a chain. Reads go out together (Multicall3 in the app's provider). `failed`: reads
 * that got no answer (an RPC that failed) — with none answered at all the scan throws.
 */
export async function scanApprovals(provider: Provider, scan: ApprovalScan, now = Date.now()): Promise<{ list: Approval[]; asked: number; failed: number }> {
  const notes = (scan.notes ?? []).filter((note) => note.chainId === scan.chainId);
  const extra = (scan.extra ?? []).filter((address) => isAddress(address)).map((address) => getAddress(address));
  const spenders = new Set([...knownSpenders(scan.chainId).keys(), ...extra, ...notes.map((note) => note.spender)]);
  const tokens = new Set([...scan.tokens.filter((token) => isAddress(token)).map((token) => getAddress(token)), ...notes.filter((note) => note.kind !== 'positions').map((note) => note.token)]);
  const list: Approval[] = [];
  let asked = 0;
  let failed = 0;
  let firstError: unknown;
  const read = async <T>(call: Promise<T>, use: (value: T) => void) => {
    asked++;
    try {
      use(await call);
    } catch (error) {
      // the address answered: no such contract on this chain (Permit2 is not everywhere) or not such a function
      if (isDefinite(error)) return;
      failed++;
      firstError ??= error;
    }
  };
  const jobs: Promise<void>[] = [];
  const p2 = new Contract(PERMIT2, PERMIT2_ABI, provider);
  for (const token of tokens) {
    const contract = new Contract(token, ERC20_ABI, provider);
    for (const spender of spenders) {
      if (same(token, spender)) continue;
      jobs.push(
        read(contract.allowance(scan.owner, spender) as Promise<bigint>, (amount) => {
          if (amount > 0n) list.push({ chainId: scan.chainId, kind: 'token', token, spender, amount });
        }),
      );
      if (same(spender, PERMIT2)) continue;
      jobs.push(
        read(p2.allowance(scan.owner, token, spender) as Promise<[bigint, bigint, bigint]>, ([amount, expiration]) => {
          if (amount > 0n && Number(expiration) * 1000 > now) list.push({ chainId: scan.chainId, kind: 'permit2', token, spender, amount, expires: Number(expiration) });
        }),
      );
    }
  }
  const managers = new Set([...Object.values(DEXES).flatMap((dex) => dex.chains[scan.chainId]?.positionManager ?? []).filter((address) => isAddress(address)).map((address) => getAddress(address)), ...notes.filter((note) => note.kind === 'positions').map((note) => note.token)]);
  const operators = new Set([...extra, ...notes.filter((note) => note.kind === 'positions').map((note) => note.spender)]);
  for (const manager of managers) {
    for (const operator of operators) {
      jobs.push(
        read(new Contract(manager, NFT_ABI, provider).isApprovedForAll(scan.owner, operator) as Promise<boolean>, (approved) => {
          if (approved) list.push({ chainId: scan.chainId, kind: 'positions', token: manager, spender: operator });
        }),
      );
    }
  }
  await Promise.all(jobs);
  if (asked && failed === asked) throw firstError;
  const rank = (entry: Approval) => (entry.kind === 'positions' ? 3 : (entry.amount ?? 0n) >= UNLIMITED_FROM ? 2 : 1);
  return { list: list.sort((a, b) => rank(b) - rank(a) || a.token.localeCompare(b.token) || a.spender.localeCompare(b.spender)), asked, failed };
}

/** The transaction that takes an approval back. */
export function revokeCall(entry: Approval): { to: string; data: string } {
  switch (entry.kind) {
    case 'token':
      return { to: entry.token, data: erc20.encodeFunctionData('approve', [entry.spender, 0n]) };
    case 'permit2':
      return { to: PERMIT2, data: permit2.encodeFunctionData('approve', [entry.token, entry.spender, 0n, 0n]) };
    case 'positions':
      return { to: entry.token, data: nft.encodeFunctionData('setApprovalForAll', [entry.spender, false]) };
  }
}

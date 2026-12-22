// Every position of a wallet in Uniswap V4's PositionManager, which offers no list of an owner's token ids (only how
// many it holds). The runtime code of scripts/owner-scan/OwnerScan.sol is put at the manager's address for one
// eth_call (a state override, nothing is sent): it reads the owners from the manager's own storage, 20,000 ids at once,
// from the newest id back until as many are found as the manager counts. What was read is kept, so a search that
// stopped (time, a limit of the RPC) goes on there and the next one only reads the new ids.
// Checked on 22.12.2026 on the ten chains of the app with Uniswap V4 the environment reaches: the owners lie in the
// mapping at slot 2 (solmate's ERC721), every public RPC runs the code for 20,000 ids (50 million gas).
// Rebuild: solc-0.7.6 --optimize --optimize-runs 200 --bin-runtime scripts/owner-scan/OwnerScan.sol
import { AbiCoder, getAddress } from 'ethers';
import type { RawCaller } from './swap-quoter.ts';

export const OWNER_SCAN_CODE =
  '0x6080604052348015600f57600080fd5b5060008035602080356040803560028452815b8184101560465783875285838820541415603c5783815284015b6001840193506022565b603f19810183f3fea26469706673582212203943206332a4d3f4ed9fff68a3e194fc7a612fbb946716c1cd15d6a02964f05764736f6c63430007060033';

/** Ids one call reads: 50 million gas (the usual limit of a node's eth_call) are enough for about 22,000. */
const CHUNK = 20_000;
const MIN_CHUNK = 1_000;
/** Calls at once: public RPCs limit the requests of a second. */
const PARALLEL = 2;
/** A search ends after this time and goes on at the next one. */
const BUDGET_MS = 60_000;
/** Ids kept of one wallet, at most (a wallet with more is a contract or a market maker). */
const MAX_KEPT = 2_000;

/** What a search read: the ids from `from` up to (not including) `to`, and the wallet's among them. */
export interface OwnerScan {
  from: number;
  to: number;
  ids: string[];
}

export function parseOwnerScan(json: unknown): OwnerScan | undefined {
  const value = json as Partial<OwnerScan> | null;
  if (!value || !Number.isSafeInteger(value.from) || !Number.isSafeInteger(value.to) || !Array.isArray(value.ids)) return undefined;
  if (value.from! < 1 || value.to! < value.from!) return undefined;
  if (!value.ids.every((id) => typeof id === 'string' && /^\d{1,15}$/.test(id))) return undefined;
  return { from: value.from!, to: value.to!, ids: value.ids as string[] };
}

/** Parameters of the eth_call that lists the owner's ids from `from` up to (not including) `to`. */
export function ownerScanCall(contract: string, owner: string, from: number, to: number): unknown[] {
  return [
    { to: contract, data: AbiCoder.defaultAbiCoder().encode(['address', 'uint256', 'uint256'], [owner, from, to]) },
    'latest',
    { [contract]: { code: OWNER_SCAN_CODE } },
  ];
}

export function decodeOwnerScan(result: string): bigint[] {
  const hex = result.slice(2);
  if (hex.length % 64 !== 0) throw new Error('unlesbare Antwort');
  return (hex.match(/.{64}/g) ?? []).map((word) => BigInt(`0x${word}`));
}

/**
 * The ids of `owner` in the ERC-721 `contract`, newest first. `count`: how many the contract counts for the owner,
 * `next`: its next id. `stillOwned` tells which of the kept ids are still the owner's. `keep` gets the state after
 * every step. Throws if not even the first call was answered (an RPC without state overrides).
 */
export async function scanOwnedIds(
  provider: RawCaller,
  contract: string,
  owner: string,
  options: {
    count: number;
    next: number;
    kept?: OwnerScan;
    stillOwned: (ids: bigint[]) => Promise<bigint[]>;
    keep?: (scan: OwnerScan) => void;
    budgetMs?: number;
    chunk?: number;
    now?: () => number;
  },
): Promise<{ ids: bigint[]; complete: boolean }> {
  const { count, next } = options;
  const target = getAddress(contract);
  const me = getAddress(owner);
  const now = options.now ?? Date.now;
  const end = now() + (options.budgetMs ?? BUDGET_MS);
  let chunk = options.chunk ?? CHUNK;
  let answered = false;
  // kept ids that were sold or burned since do not count
  const kept = options.kept && options.kept.to <= next ? options.kept : undefined;
  const found = new Set((kept ? await options.stillOwned(kept.ids.map(BigInt)) : []).map(String));
  let from = kept?.from ?? next;
  let to = kept?.to ?? next;
  const save = () => options.keep?.({ from, to, ids: [...found].slice(0, MAX_KEPT) });

  /** One range, in halves if the node runs out of gas or time. */
  const read = async (low: number, high: number): Promise<void> => {
    try {
      const result = (await provider.send('eth_call', ownerScanCall(target, me, low, high))) as string;
      answered = true;
      for (const id of decodeOwnerScan(result)) found.add(String(id));
    } catch (error) {
      if (high - low <= MIN_CHUNK || !tooMuch(error)) throw error;
      chunk = Math.max(MIN_CHUNK, Math.min(chunk, Math.ceil((high - low) / 2)));
      const middle = low + Math.ceil((high - low) / 2);
      await read(middle, high);
      await read(low, middle);
    }
  };

  try {
    // the ids since the last search
    while (to < next && found.size < count && now() < end) {
      const high = Math.min(next, to + chunk);
      await read(to, high);
      to = high;
      save();
    }
    // back to the first id
    while (to >= next && from > 1 && found.size < count && now() < end) {
      const ranges: [number, number][] = [];
      let high = from;
      while (ranges.length < PARALLEL && high > 1) {
        const low = Math.max(1, high - chunk);
        ranges.push([low, high]);
        high = low;
      }
      const results = await Promise.allSettled(ranges.map(([low, high]) => read(low, high)));
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') throw result.reason;
        from = ranges[index]![0];
        save();
      }
    }
  } catch (error) {
    // an RPC that answers nothing of this at all: the caller searches another way
    if (!answered) throw error;
  }
  const complete = found.size >= count;
  // all ids read and still some missing: an old one came to the wallet since it was read, the next search starts anew
  if (!complete && from <= 1 && to >= next) {
    from = next;
    to = next;
  }
  save();
  return { ids: [...found].map(BigInt).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)), complete };
}

/** The node gave up on the size of the call (its gas or time limit), not on the call itself. */
function tooMuch(error: unknown): boolean {
  const inner = (error as { error?: { message?: unknown }; info?: { error?: { message?: unknown } } } | undefined) ?? {};
  const text = `${String(inner.error?.message ?? inner.info?.error?.message ?? '')} ${error instanceof Error ? error.message : String(error)}`;
  return /out of gas|gas required|exceeds|timeout|timed out|aborted|gas limit|gas cap/i.test(text);
}

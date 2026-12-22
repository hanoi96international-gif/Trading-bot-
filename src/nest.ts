// Nest (usenest.xyz, HyperEVM): NEST emissions for liquidity in range. The pools' gauges hand their NEST to Nest's
// GaugeRewarder; Nest's server ("Blaze") counts what each wallet's positions earned while in range and signs the
// running total. claim(totalAmount, deadline, signature) at the GaugeRewarder pays totalAmount − claimed(wallet) to
// the wallet that sends it (the signature names the wallet). Checked 19.12.2026:
//   - GET app.usenest.xyz/api/blaze/claim/claim-data?publicAddress=<wallet> answers {user, amount, timestamp,
//     identifier, signature} (CORS *): amount is the total the wallet earned (it grows with every call), timestamp the
//     deadline of the signature (one hour ahead), identifier null for the wallet's claim; HTTP 400 ("User has no points
//     to claim") for a wallet without NEST.
//   - With identifier null the signature fits claim(uint256,uint256,bytes) (0x5eddd157; an eth_call from the wallet
//     went through with 103,534 gas); claim(uint256,uint256,bytes32,bytes) with a zero identifier reverts with
//     InvalidSignature() (0x8baa579f). The four-argument form is for claims with an identifier (single positions).
//   - The GaugeRewarder (proxy 0xfF01…22eA, implementation 0xafbf…2ac3) has token() = NEST and claimed(address).
// Nest's app reports every liquidity transaction to its server (GET …/api/listener/api/transaction-notification/…,
// v3-liquidity after a mint or an increase, v3-decrease-liquidity and v3-burn with the pool), and the claim
// (…/claim?claimTransaction=). The bot does the same, best effort: the server's count is what pays the NEST.
//
// Alandale (app.alandale.xyz, Robinhood Chain) runs the same GaugeRewarder for LUTE (proxy 0x8A76…799D, EIP-712 name
// "GaugeRewarder", claim(uint256,uint256,bytes)). Checked 19.12.2026: GET app.alandale.xyz/api/claim?address=<wallet>
// answers {totalAmount, deadline, signature} (no wallet in the answer, no CORS header: the web app cannot read it) or
// null for a wallet without LUTE; the deadline is about 30 days ahead. An eth_call of the claim from a wallet that
// claimed before went through (90,721 gas), from another address it reverts with InvalidSignature(). Alandale's app
// reports nothing to its server (the server counts the positions itself).
import { Contract, type Provider, ZeroHash, getAddress, isHexString } from 'ethers';
import { lazyInterface } from './lazy-interface.ts';
import { NEST_REWARDER_ABI } from './abis.ts';

export const NEST_API = 'https://app.usenest.xyz/api';
/** Nest's GaugeRewarder on HyperEVM: pays the NEST of the wallets against the server's signature. */
export const NEST_REWARDER = '0xfF0124cf664240e5573282511042d7033C3f22eA';
export const NEST_TOKEN = '0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035';

/** A GET that gives status and body (Nest answers 400 for a wallet without NEST). */
export type ApiGet = (url: string) => Promise<{ status: number; body: string }>;

/** A server that counts a DEX's rewards for whole wallets and signs the claims at its GaugeRewarder. */
export interface RewardServer {
  /** Host of the server and the site (texts: "… stehen auf <site>"). */
  site: string;
  /** The GaugeRewarder that pays against the server's signature. */
  rewarder: string;
  /** URL of the wallet's signed claim. */
  claimUrl(account: string): string;
  /** The claim in the answer; undefined: nothing to claim. Throws on anything else (no transaction then). */
  parse(status: number, body: string, account: string): NestClaim | undefined;
  /** Nest: the server learns of each liquidity transaction and claim from the app (and from the bot). */
  notices: boolean;
  /** The server answers other sites (CORS): the web app can read it. */
  cors: boolean;
}

export const NEST_SERVER: RewardServer = {
  site: 'app.usenest.xyz',
  rewarder: NEST_REWARDER,
  claimUrl: (account) => claimDataUrl(account),
  parse: (status, body, account) => parseClaimData(status, body, account),
  notices: true,
  cors: true,
};

export const ALANDALE_API = 'https://app.alandale.xyz/api';
/** Alandale's GaugeRewarder on the Robinhood Chain (LUTE). */
export const ALANDALE_REWARDER = '0x8A76f49e091F21C896122B4879541930322b799D';

export const ALANDALE_SERVER: RewardServer = {
  site: 'app.alandale.xyz',
  rewarder: ALANDALE_REWARDER,
  claimUrl: (account) => `${ALANDALE_API}/claim?address=${getAddress(account).toLowerCase()}`,
  parse: (status, body) => parseAlandaleClaim(status, body),
  notices: false,
  cors: false,
};

/** The reward server of a DEX that pays for whole wallets (walletRewards). */
export function rewardServer(dex: string): RewardServer | undefined {
  return dex === 'nest-cl' ? NEST_SERVER : dex === 'alandale' ? ALANDALE_SERVER : undefined;
}

/** A claim the server signed for a wallet. */
export interface NestClaim {
  /** What the wallet earned in all (wei of NEST); the rewarder pays the part not claimed yet. */
  total: bigint;
  /** End of the signature (unix seconds). */
  deadline: number;
  /** bytes32; undefined: the wallet's claim (claim with three arguments). */
  identifier?: string;
  signature: string;
}

/** What the wallet can claim now. */
export interface NestOwed {
  /** NEST not claimed yet (wei). */
  amount: bigint;
  /** The signed claim (undefined: the server has nothing for the wallet). */
  claim?: NestClaim;
  /** When the server was asked (ms). */
  asOf: number;
}

/** A claim is sent only while its signature has this long left (the transaction needs time to get in). */
export const CLAIM_MARGIN_S = 5 * 60;
/** The server's answer for a wallet counts this long for the card (claims ask again). */
export const OWED_KEEP_MS = 2 * 60_000;

const rewarder = lazyInterface(NEST_REWARDER_ABI);
const claimThree = lazyInterface(['function claim(uint256 totalAmount, uint256 deadline, bytes signature)']);

export function claimDataUrl(account: string): string {
  return `${NEST_API}/blaze/claim/claim-data?publicAddress=${getAddress(account).toLowerCase()}`;
}

/**
 * The server's claim for a wallet; undefined for "nothing to claim" (HTTP 400 or 404). Anything that is not a claim
 * for this wallet throws (the bot sends no transaction on it).
 */
export function parseClaimData(status: number, body: string, account: string): NestClaim | undefined {
  if (status === 400 || status === 404) return undefined;
  if (status !== 200) throw new Error(`app.usenest.xyz antwortet mit HTTP ${status}`);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('app.usenest.xyz antwortet ohne lesbare Daten.');
  }
  const record = (data ?? {}) as Record<string, unknown>;
  const user = typeof record.user === 'string' ? record.user : '';
  if (!/^0x[0-9a-fA-F]{40}$/.test(user) || getAddress(user) !== getAddress(account)) {
    throw new Error('app.usenest.xyz antwortet für eine andere Wallet.');
  }
  const amount = typeof record.amount === 'string' || typeof record.amount === 'number' ? String(record.amount) : '';
  const deadline = Number(record.timestamp);
  const signature = typeof record.signature === 'string' ? record.signature : '';
  if (!/^\d+$/.test(amount) || !Number.isSafeInteger(deadline) || deadline <= 0 || !isHexString(signature) || signature.length < 132) {
    throw new Error('app.usenest.xyz antwortet mit einer unvollständigen Abholung.');
  }
  const identifier = record.identifier;
  if (identifier !== null && identifier !== undefined && !(typeof identifier === 'string' && isHexString(identifier, 32))) {
    throw new Error('app.usenest.xyz antwortet mit einer unbekannten Kennung.');
  }
  return {
    total: BigInt(amount),
    deadline,
    ...(typeof identifier === 'string' && identifier !== ZeroHash ? { identifier } : {}),
    signature,
  };
}

/**
 * Alandale's claim: {totalAmount, deadline, signature} or null (nothing to claim). The answer names no wallet: a claim
 * signed for another one would revert (InvalidSignature), and the bot simulates every claim before sending it.
 */
export function parseAlandaleClaim(status: number, body: string): NestClaim | undefined {
  // 200 with null is "nothing to claim"; anything but 200 (a moved API too) is no answer
  if (status !== 200) throw new Error(`app.alandale.xyz antwortet mit HTTP ${status}`);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('app.alandale.xyz antwortet ohne lesbare Daten.');
  }
  if (data === null) return undefined;
  const record = (data ?? {}) as Record<string, unknown>;
  const amount = typeof record.totalAmount === 'string' || typeof record.totalAmount === 'number' ? String(record.totalAmount) : '';
  const deadline = Number(record.deadline);
  const signature = typeof record.signature === 'string' ? record.signature : '';
  if (!/^\d+$/.test(amount) || !Number.isSafeInteger(deadline) || deadline <= 0 || !isHexString(signature) || signature.length < 132) {
    throw new Error('app.alandale.xyz antwortet mit einer unvollständigen Abholung.');
  }
  return { total: BigInt(amount), deadline, signature };
}

/** Calldata of the claim at the GaugeRewarder. */
export function claimCall(claim: NestClaim): string {
  return claim.identifier
    ? rewarder.encodeFunctionData('claim', [claim.total, claim.deadline, claim.identifier, claim.signature])
    : claimThree.encodeFunctionData('claim', [claim.total, claim.deadline, claim.signature]);
}

/** What Nest's app reports to its server after a transaction (the server counts the positions from it). */
export type NestNotice = 'add' | 'decrease' | 'burn' | 'claim';

export function noticeUrl(kind: NestNotice, txHash: string, chainId: string, pool?: string): string {
  const base = `${NEST_API}/listener/api/transaction-notification`;
  const params = new URLSearchParams(kind === 'claim' ? { claimTransaction: txHash, chainId } : { transactionHash: txHash, chainId });
  if ((kind === 'decrease' || kind === 'burn') && pool) params.set('poolAddress', getAddress(pool).toLowerCase());
  const path = kind === 'add' ? 'v3-liquidity' : kind === 'decrease' ? 'v3-decrease-liquidity' : kind === 'burn' ? 'v3-burn' : 'claim';
  return `${base}/${path}?${params}`;
}

/** Reports a transaction to Nest's server like its app does; never fails (best effort). */
export async function notifyNest(get: ApiGet, kind: NestNotice, txHash: string, chainId: string, pool?: string): Promise<boolean> {
  try {
    const response = await get(noticeUrl(kind, txHash, chainId, pool));
    return response.status >= 200 && response.status < 300;
  } catch {
    return false;
  }
}

/**
 * Answers of the server by the GET that asked, the server and the wallet: the bots of all positions of a wallet on that
 * DEX share them.
 */
const ANSWERS = new WeakMap<ApiGet, Map<string, { at: number; claim: Promise<NestClaim | undefined> }>>();

export class NestRewards {
  private readonly contract: Contract;

  constructor(
    private readonly provider: Provider,
    private readonly get: ApiGet,
    private readonly now: () => number = Date.now,
    readonly server: RewardServer = NEST_SERVER,
  ) {
    this.contract = new Contract(server.rewarder, NEST_REWARDER_ABI, provider);
  }

  /** The GaugeRewarder that pays the claims. */
  get rewarder(): string {
    return this.server.rewarder;
  }

  /** The server's claim for the wallet: a fresh one for a claim, one of the last minutes for the card. */
  async claimData(account: string, fresh = false): Promise<{ claim?: NestClaim; asOf: number }> {
    let answers = ANSWERS.get(this.get);
    if (!answers) ANSWERS.set(this.get, (answers = new Map()));
    const wallet = getAddress(account);
    const key = `${this.server.site}:${wallet}`;
    const known = answers.get(key);
    if (known && !fresh && this.now() - known.at < OWED_KEEP_MS) return { claim: await known.claim, asOf: known.at };
    const at = this.now();
    const claim = this.get(this.server.claimUrl(wallet)).then((response) => this.server.parse(response.status, response.body, wallet));
    answers.set(key, { at, claim });
    try {
      return { claim: await claim, asOf: at };
    } catch (error) {
      // a failure is not kept: the next look asks again
      if (answers.get(key)?.claim === claim) answers.delete(key);
      throw error;
    }
  }

  /** NEST the wallet claimed so far. */
  async claimed(account: string, blockTag: number | 'latest' = 'latest'): Promise<bigint> {
    return (await this.contract.claimed(account, { blockTag })) as bigint;
  }

  /**
   * What the wallet can claim: the server's total minus what the rewarder paid. For a claim (forClaim) the server is
   * asked again and the signature must have CLAIM_MARGIN_S left, else no claim is offered.
   */
  async owed(account: string, forClaim = false, blockTag: number | 'latest' = 'latest'): Promise<NestOwed> {
    const [{ claim, asOf }, claimed] = await Promise.all([this.claimData(account, forClaim), this.claimed(account, blockTag)]);
    if (!claim) return { amount: 0n, asOf };
    const amount = claim.total > claimed ? claim.total - claimed : 0n;
    const usable = amount > 0n && (!forClaim || claim.deadline - Math.floor(this.now() / 1000) >= CLAIM_MARGIN_S);
    return { amount, ...(usable ? { claim } : {}), asOf };
  }

  /** Reports a transaction to Nest's server like its app does; never fails (best effort). Other servers: nothing. */
  async notify(kind: NestNotice, txHash: string, chainId: string, pool?: string): Promise<boolean> {
    if (!this.server.notices) return false;
    return notifyNest(this.get, kind, txHash, chainId, pool);
  }

  /** Forgets the server's answer for the wallet (after a claim: the next card asks again). */
  forget(account: string): void {
    ANSWERS.get(this.get)?.delete(`${this.server.site}:${getAddress(account)}`);
  }
}

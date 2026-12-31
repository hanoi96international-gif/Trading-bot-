// Open Merkl rewards of the wallet on all chains of the app: read for the overview, claimed with one tap. Merkl pays
// campaigns for positions in many pools and for deposits in vaults; the rewards lie at Merkl's Distributor until
// somebody claims them. The harvest bot does the same by itself; both use the checks of src/merkl.ts.
import { savedEntries } from '../saved.ts';
import { formatUnits } from 'ethers';
import { type MerklClaimable, claimSelection, valueUsd } from '../bots.ts';
import { chainLabel } from '../chains.ts';
import type { HttpResponse } from '../http.ts';
import { busyCause } from '../no-connection.ts';
import { type MerklLog, type MerklNode, type MerklPending, claimedTokens, merklClaimData, merklRewardsUrl, openMerklRewards, parseMerklRewards, simulateMerklClaim } from '../merkl.ts';
import type { ApiRequest } from './device.ts';
import type { KeyValueStorage } from './platform.ts';
import { TradeError } from './trader.ts';

export const MERKL_KEY = 'merklOffen';
/** After a reading that failed the next one waits this long. */
const RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;
/** Worth less than this in dollars: not listed (a claim would cost more). */
const DUST_USD = 0.01;

export interface MerklToken {
  token: string;
  symbol: string;
  /** In whole tokens. */
  amount: number;
  usd?: number;
}

export interface MerklChainRewards {
  chainId: string;
  /** Claimable now, the most valuable first. */
  tokens: MerklToken[];
  usd: number;
  /** Earned, but not released by Merkl yet. */
  pendingUsd: number;
}

export interface MerklRewardsState {
  /** When the rewards were read (undefined: not yet). */
  at?: number;
  loading: boolean;
  error?: string;
  chains: MerklChainRewards[];
}

/** A claim that was checked at the Distributor, ready to be sent. */
export interface MerklClaimPlan {
  chainId: string;
  to: string;
  data: string;
  tokens: MerklToken[];
  /** The rewards it names, with their raw amounts. */
  rewards: MerklClaimable[];
  usd: number;
  /** Symbols whose transfer the claim refuses at the moment. */
  refused: string[];
  /** Estimated gas in dollars, where the gas coin has a price. */
  gasUsd?: number;
}

export interface MerklHost {
  storage: KeyValueStorage;
  /** The wallet's address (undefined without a wallet). */
  address(): string | undefined;
  /** Chains to ask for. */
  chains(): readonly string[];
  requester?: (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;
  node(chainId: string): MerklNode & { estimateGas(tx: { from: string; to: string; data: string }): Promise<bigint> };
  distributor: string;
  /** Price in dollars of a token Merkl names no price for. */
  priceOf(chainId: string, token: string): Promise<number | undefined>;
  gasUsd(chainId: string, units: bigint): Promise<number | undefined>;
  /** A rebalance of a position on the chain is open: its tokens lie in the wallet. */
  chainBusy(chainId: string): boolean;
  /** Symbol and decimals of a token. */
  tokenMeta(chainId: string, token: string): Promise<{ symbol: string; decimals: number }>;
  /** Signs and sends as the wallet of the app, and waits until it is mined. */
  send(chainId: string, tx: { to: string; data: string }): Promise<{ hash: string; logs: readonly MerklLog[] }>;
  changed(): void;
}

interface Saved {
  address: string;
  at: number;
  chains: MerklChainRewards[];
}

export class MerklRewardsBook {
  private saved?: Saved;
  private running?: Promise<void>;
  private failedAt?: number;
  private error?: string;

  constructor(
    private readonly host: MerklHost,
    private readonly now: () => number = Date.now,
  ) {
    try {
      const saved = JSON.parse(host.storage.get(MERKL_KEY) ?? 'null') as Saved | null;
      if (saved && typeof saved.address === 'string' && Number.isFinite(saved.at) && Array.isArray(saved.chains)) {
        this.saved = { ...saved, chains: savedEntries<MerklChainRewards>(saved.chains, { chainId: 'string', tokens: 'list', usd: 'number', pendingUsd: 'number' }) };
      }
    } catch {
      // nothing usable: read again
    }
  }

  state(): MerklRewardsState {
    const own = this.own();
    return { at: own?.at, loading: this.running !== undefined, error: this.error, chains: own?.chains ?? [] };
  }

  /** Dollars claimable now on all chains. */
  usd(): number {
    return this.state().chains.reduce((sum, chain) => sum + chain.usd, 0);
  }

  /** Reads the rewards again when the last reading is older; after a failure not before five minutes. */
  refreshIfOlder(maxAgeMs: number): void {
    const now = this.now();
    if (!this.host.requester || !this.host.address() || this.running) return;
    if (this.failedAt !== undefined && now - this.failedAt < RETRY_MS) return;
    const at = this.own()?.at;
    if (at !== undefined && now - at < maxAgeMs) return;
    void this.refresh();
  }

  /** One reading at a time; a failure keeps the rewards read before. */
  refresh(): Promise<void> {
    this.running ??= this.read()
      .then(
        () => {
          this.error = undefined;
          this.failedAt = undefined;
        },
        (error: unknown) => {
          this.error = error instanceof Error ? error.message : String(error);
          this.failedAt = this.now();
        },
      )
      .finally(() => {
        this.running = undefined;
        this.host.changed();
      });
    return this.running;
  }

  /** The wallet was removed from the app. */
  clear(): void {
    this.saved = undefined;
    this.error = undefined;
    this.failedAt = undefined;
    this.host.storage.remove(MERKL_KEY);
  }

  /** Checks a claim of everything on the chain: the newest proofs, the Distributor's own count, a simulation. */
  async prepare(chainId: string): Promise<MerklClaimPlan> {
    const address = this.address();
    this.assertFree(chainId);
    const { root, rewards } = parseMerklRewards(await this.ask(address, chainId), chainId, address);
    if (!rewards.length) throw new TradeError(`Auf ${chainLabel(chainId)} liegt bei Merkl gerade nichts zum Abholen.`);
    const node = this.host.node(chainId);
    const { root: accepted, open } = await openMerklRewards(node, this.host.distributor, address, rewards);
    await this.price(chainId, open);
    const { take } = claimSelection(open, 0);
    if (!take.length) throw new TradeError(`Auf ${chainLabel(chainId)} liegt bei Merkl gerade nichts zum Abholen.`);
    if (root && accepted.toLowerCase() !== root.toLowerCase()) {
      throw new TradeError('Merkl bringt gerade einen neuen Stand auf die Chain. In ein paar Minuten geht das Abholen wieder.');
    }
    const passed = await simulateMerklClaim(node, this.host.distributor, address, take);
    const data = merklClaimData(address, passed.take);
    const units = await node.estimateGas({ from: address, to: this.host.distributor, data }).catch(() => undefined);
    const gasUsd = units === undefined ? undefined : await this.host.gasUsd(chainId, units).catch(() => undefined);
    return {
      chainId,
      to: this.host.distributor,
      data,
      tokens: passed.take.map(tokenOf),
      rewards: passed.take,
      usd: passed.take.reduce((sum, reward) => sum + valueUsd(reward), 0),
      refused: passed.refused.map((reward) => reward.symbol),
      gasUsd,
    };
  }

  /** Sends the claim; what it brought by the transfers of its transaction, never what Merkl announced. */
  async claim(plan: MerklClaimPlan): Promise<{ hash: string; got: { address: string; symbol: string; decimals: number; amount: bigint }[] }> {
    const { chainId } = plan;
    const address = this.address();
    this.assertFree(chainId);
    const { hash, logs } = await this.host.send(chainId, { to: plan.to, data: plan.data });
    // the claim is mined: the list no longer offers it, whether the next reading works or not
    if (this.saved) {
      this.saved.chains = this.saved.chains.filter((chain) => chain.chainId !== chainId);
      this.store();
    }
    void this.refresh();
    const got = await claimedTokens(logs, address, plan.rewards, (token) => this.host.tokenMeta(chainId, token));
    return { hash, got: got.map(({ token, symbol, decimals, amount }) => ({ address: token, symbol, decimals, amount })) };
  }

  private address(): string {
    const address = this.host.address();
    if (!address) throw new TradeError('Keine Wallet in der App.');
    return address;
  }

  private assertFree(chainId: string): void {
    if (this.host.chainBusy(chainId)) {
      throw new TradeError(`Auf ${chainLabel(chainId)} läuft gerade ein Rebalance oder ein anderer Vorgang einer Position. Danach geht das Abholen wieder.`);
    }
  }

  private own(): Saved | undefined {
    const address = this.host.address()?.toLowerCase();
    return address !== undefined && this.saved?.address === address ? this.saved : undefined;
  }

  private async ask(address: string, chainIds: string): Promise<unknown> {
    const { requester } = this.host;
    if (!requester) throw new TradeError('Diese Version der App kann Merkl nicht abfragen. Bitte die App aktualisieren.');
    const response = await requester({ method: 'GET', url: merklRewardsUrl(address, chainIds), headers: { accept: 'application/json' } }, TIMEOUT_MS);
    if (response.status !== 200) throw new TradeError(`Merkl antwortet nicht (${response.status ? `HTTP ${response.status}` : 'keine Verbindung'}).`, busyCause(response.status));
    try {
      return JSON.parse(response.body) as unknown;
    } catch {
      throw new TradeError('Merkl: unlesbare Antwort.');
    }
  }

  private async read(): Promise<void> {
    const address = this.address();
    const chainIds = this.host.chains();
    const body = await this.ask(address, chainIds.join(','));
    if (!Array.isArray(body)) throw new TradeError('Merkl: unerwartete Antwort.');
    const read = await Promise.all(
      chainIds.map(async (chainId): Promise<MerklChainRewards | undefined> => {
        const { rewards, pending } = parseMerklRewards(body, chainId, address);
        if (!rewards.length && !pending.length) return undefined;
        let open: MerklClaimable[] = rewards;
        if (rewards.some((reward) => reward.claimable > 0n)) {
          // the API lags behind a claim: the Distributor knows better (without an answer the API's numbers stay)
          const counted = await openMerklRewards(this.host.node(chainId), this.host.distributor, address, rewards).catch(() => undefined);
          if (counted) open = counted.open;
        }
        open = open.filter((reward) => reward.claimable > 0n);
        await Promise.all([this.price(chainId, open), this.price(chainId, pending)]);
        const tokens = open
          .map(tokenOf)
          .filter((token) => token.usd === undefined || token.usd >= DUST_USD)
          .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
        const usd = tokens.reduce((sum, token) => sum + (token.usd ?? 0), 0);
        const pendingUsd = pending.reduce((sum, token) => sum + (token.price ?? 0) * Number(formatUnits(token.amount, token.decimals)), 0);
        return tokens.length || pendingUsd >= DUST_USD ? { chainId, tokens, usd, pendingUsd } : undefined;
      }),
    );
    // the wallet changed while Merkl was asked: the answer belongs to the one before
    if (this.host.address() !== address) return;
    this.saved = {
      address: address.toLowerCase(),
      at: this.now(),
      chains: read.filter((chain): chain is MerklChainRewards => chain !== undefined).sort((a, b) => b.usd - a.usd),
    };
    this.store();
  }

  private store(): void {
    try {
      this.host.storage.set(MERKL_KEY, JSON.stringify(this.saved));
    } catch {
      // only a memory for the next start
    }
  }

  private async price(chainId: string, rewards: (MerklClaimable | MerklPending)[]): Promise<void> {
    await Promise.all(
      rewards.map(async (reward) => {
        reward.price ??= await this.host.priceOf(chainId, reward.token).catch(() => undefined);
      }),
    );
  }
}

function tokenOf(reward: MerklClaimable): MerklToken {
  return {
    token: reward.token,
    symbol: reward.symbol,
    amount: Number(formatUnits(reward.claimable, reward.decimals)),
    usd: reward.price === undefined ? undefined : valueUsd(reward),
  };
}

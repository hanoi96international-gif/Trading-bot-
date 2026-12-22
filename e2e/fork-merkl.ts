// Merkl's real Distributor on a fork (no real money): the app's own reading and claim (src/app/merkl-rewards.ts) for
// wallets that really have rewards of a running campaign. Amounts and proofs come from Merkl's API, the wallets are
// impersonated on the fork. FORK_CHAIN picks the chain, FORK_WALLETS how many wallets claim.
// Needs anvil, an RPC of the chain (FORK_URL) and api.merkl.xyz. npm run fork:merkl
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Contract, JsonRpcProvider, Network, getAddress } from 'ethers';
import { ERC20_ABI } from '../src/abis.ts';
import { chainLabel } from '../src/chains.ts';
import { MERKL_DISTRIBUTOR } from '../src/merkl.ts';
import { type MerklHost, MerklRewardsBook } from '../src/app/merkl-rewards.ts';

const RPCS: Record<string, string> = {
  '1': 'https://ethereum-rpc.publicnode.com',
  '56': 'https://bsc-rpc.publicnode.com',
  '137': 'https://polygon-bor-rpc.publicnode.com',
  '999': 'https://rpc.hypurrscan.io',
  '4663': 'https://rpc.mainnet.chain.robinhood.com',
  '8453': 'https://mainnet.base.org',
  '42161': 'https://arb1.arbitrum.io/rpc',
};
const CHAIN = process.env.FORK_CHAIN ?? '8453';
const FORK_URL = process.env.FORK_URL ?? RPCS[CHAIN];
if (!FORK_URL) throw new Error(`FORK_CHAIN ${CHAIN}: nur ${Object.keys(RPCS).join(', ')} (oder FORK_URL)`);
const PORT = Number(process.env.E2E_PORT ?? 8564);
const WALLETS = Number(process.env.FORK_WALLETS ?? 2);
const API = 'https://api.merkl.xyz/v4';

const json = async (url: string): Promise<unknown> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
};

// wallets with unclaimed rewards of the chain's biggest running campaigns
const opportunities = (await json(`${API}/opportunities?${new URLSearchParams({ chainId: CHAIN, status: 'LIVE', campaigns: 'true', items: '40' })}`)) as {
  name: string;
  dailyRewards?: number;
  campaigns?: { campaignId: string; distributionChainId?: number | string }[];
}[];
opportunities.sort((a, b) => (b.dailyRewards ?? 0) - (a.dailyRewards ?? 0));
const candidates = new Set<string>();
for (const opportunity of opportunities) {
  for (const campaign of (opportunity.campaigns ?? []).slice(0, 2)) {
    if (candidates.size >= 60) break;
    const list = (await json(`${API}/rewards/?${new URLSearchParams({ chainId: CHAIN, campaignId: campaign.campaignId, items: '20' })}`).catch(() => [])) as { recipient?: string; amount?: string; claimed?: string }[];
    for (const row of list) if (row.recipient && BigInt(row.amount ?? 0) > BigInt(row.claimed ?? 0)) candidates.add(getAddress(row.recipient));
  }
}
console.log(`${chainLabel(CHAIN)}: ${opportunities.length} laufende Kampagnen, ${candidates.size} Wallets mit offenen Rewards`);
assert.ok(candidates.size, 'Wallets mit offenen Rewards');

const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', FORK_URL, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const network = Network.from(Number(CHAIN));
const provider = new JsonRpcProvider(`http://127.0.0.1:${PORT}`, network, { staticNetwork: network, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.send('eth_blockNumber', []);
    break;
  } catch {
    if (i > 120) throw new Error('anvil startet nicht');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

let done = 0;
for (const user of candidates) {
  if (done >= WALLETS) break;
  // a contract as the wallet (a Safe) claims through its own code: not the app's case
  if ((await provider.getCode(user)) !== '0x') continue;
  const store = new Map<string, string>();
  const balanceOf = async (token: string) => (await new Contract(token, ERC20_ABI, provider).balanceOf(user)) as bigint;
  const host: MerklHost = {
    storage: { get: (key) => store.get(key), set: (key, value) => void store.set(key, value), remove: (key) => void store.delete(key) },
    address: () => user,
    chains: () => [CHAIN],
    requester: async (request) => {
      const response = await fetch(request.url);
      return { status: response.status, body: await response.text() };
    },
    node: () => provider,
    distributor: MERKL_DISTRIBUTOR,
    priceOf: async () => undefined,
    gasUsd: async () => undefined,
    chainBusy: () => false,
    tokenMeta: async (_, token) => {
      const contract = new Contract(token, ERC20_ABI, provider);
      return { symbol: (await contract.symbol()) as string, decimals: Number(await contract.decimals()) };
    },
    send: async (_, tx) => {
      await provider.send('anvil_impersonateAccount', [user]);
      await provider.send('anvil_setBalance', [user, '0x56bc75e2d63100000']);
      const hash = (await provider.send('eth_sendTransaction', [{ from: user, ...tx }])) as string;
      const receipt = await provider.waitForTransaction(hash, 1, 120_000);
      assert.equal(receipt?.status, 1, 'Abholen bestätigt');
      return { hash, logs: receipt!.logs };
    },
    changed: () => undefined,
  };
  const book = new MerklRewardsBook(host);
  await book.refresh();
  const { chains, error } = book.state();
  if (error) throw new Error(error);
  const listed = chains[0];
  if (!listed || listed.usd < 1) continue;
  const plan = await book.prepare(CHAIN);
  const block = await provider.getBlockNumber();
  const { got } = await book.claim(plan);
  assert.ok(!plan.rewards.length || got.length, 'etwas angekommen');
  for (const reward of plan.rewards) {
    // the token itself, or (a wrapper) the real token of the same amount
    const paid = got.find((token) => token.address === reward.token) ?? got.find((token) => token.amount === reward.claimable);
    assert.ok(paid, `${reward.symbol} angekommen`);
    assert.equal(paid.amount, reward.claimable, `${reward.symbol}: wie angezeigt`);
    if (paid.address !== reward.token) console.log(`  ${reward.symbol}: Hülle ${reward.token}, ausgezahlt ${paid.symbol} ${paid.address}`);
  }
  // by the wallet's balances: exactly what the transfers of the claim say
  for (const token of got) {
    const contract = new Contract(token.address, ERC20_ABI, provider);
    const before = (await contract.balanceOf(user, { blockTag: block })) as bigint;
    assert.equal((await balanceOf(token.address)) - before, token.amount, `${token.symbol} im Wallet`);
  }
  // the API still names them; the Distributor's own count empties the list
  await book.refresh();
  assert.equal(book.usd(), 0, 'danach nichts mehr abholbar');
  await assert.rejects(book.prepare(CHAIN), /nichts zum Abholen/);
  done++;
  console.log(`✔ ${user}: ${plan.tokens.map((token) => `${token.amount} ${token.symbol}`).join(', ')} (≈ ${plan.usd.toFixed(2)} $) wie angezeigt angekommen${plan.refused.length ? `, ${plan.refused.join(', ')} verweigert` : ''}`);
}
assert.equal(done, WALLETS, 'Wallets mit mindestens 1 $');
console.log(`\nMerkl auf ${chainLabel(CHAIN)}: der echte Distributor zahlt genau, was die App anzeigt.`);
anvil.kill();
process.exit(0);

// What a transaction would do to the wallet if it went through now: the node plays it (eth_simulateV1, nothing is sent)
// and the app adds up every movement of coins, tokens and NFTs in or out of the wallet and every right it would give
// away. Chains whose node cannot do that have no preview; the dialog says so and shows what it knows from the call.
import { AbiCoder, getAddress, id, toBeHex } from 'ethers';
import { isNoAnswer } from '../chain.ts';

export interface PreviewCall {
  from: string;
  to: string;
  value?: bigint;
  data?: string;
}

export interface TokenChange {
  /** Undefined: the chain's gas coin. */
  token?: string;
  /** Net change of the wallet, in the smallest unit (without gas). */
  delta: bigint;
}

export interface NftChange {
  contract: string;
  id: bigint;
  /** Several of one id (ERC-1155). */
  amount: bigint;
  incoming: boolean;
}

export interface GivenRight {
  token: string;
  spender: string;
  /** Undefined: all NFTs of the contract. */
  amount?: bigint;
}

export type TxPreview =
  | { state: 'ok'; changes: TokenChange[]; nfts: NftChange[]; rights: GivenRight[] }
  /** It would fail: sending it only costs gas. */
  | { state: 'fails'; reason?: string }
  /** The node cannot play transactions, or did not answer. */
  | { state: 'unknown' };

/** Who may ask a node (PostRpcProvider and every JSON-RPC provider of ethers). */
interface Node {
  send(method: string, params: unknown[]): Promise<unknown>;
}

const TRANSFER = id('Transfer(address,address,uint256)');
const TRANSFER_SINGLE = id('TransferSingle(address,address,address,uint256,uint256)');
const TRANSFER_BATCH = id('TransferBatch(address,address,address,uint256[],uint256[])');
const APPROVAL = id('Approval(address,address,uint256)');
const APPROVAL_FOR_ALL = id('ApprovalForAll(address,address,bool)');
/** Wrapped coins say so with their own events, not with Transfer. */
const DEPOSIT = id('Deposit(address,uint256)');
const WITHDRAWAL = id('Withdrawal(address,uint256)');
/** The node reports movements of the gas coin as transfers of this address. */
const COIN = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

interface Log {
  address: string;
  topics: string[];
  data: string;
}

export async function previewTx(node: Node, call: PreviewCall): Promise<TxPreview> {
  let answer: unknown;
  try {
    answer = await node.send('eth_simulateV1', [
      {
        blockStateCalls: [
          {
            calls: [
              {
                from: call.from,
                to: call.to,
                value: toBeHex(call.value ?? 0n).replace(/^0x0+(?=.)/, '0x'),
                data: call.data ?? '0x',
              },
            ],
          },
        ],
        traceTransfers: true,
        validation: false,
      },
      'latest',
    ]);
  } catch (error) {
    // too little money for the value itself is a refusal of the whole request
    if (!isNoAnswer(error) && /insufficient (funds|balance)/i.test(textOf(error))) return { state: 'fails', reason: 'Das Guthaben der Wallet reicht dafür nicht.' };
    return { state: 'unknown' };
  }
  const result = (answer as { calls?: { status?: string; logs?: Log[]; error?: { message?: string; data?: string }; returnData?: string }[] }[] | undefined)?.[0]?.calls?.[0];
  if (!result?.status) return { state: 'unknown' };
  if (BigInt(result.status) !== 1n) return { state: 'fails', reason: reasonOf(result.error?.data ?? result.returnData, result.error?.message) };
  return { state: 'ok', ...movements(result.logs ?? [], call.from) };
}

/** Adds up what the logs of a transaction moved in and out of the wallet. */
export function movements(logs: readonly Log[], wallet: string): { changes: TokenChange[]; nfts: NftChange[]; rights: GivenRight[] } {
  const me = wallet.toLowerCase();
  const sums = new Map<string, bigint>();
  const nfts: NftChange[] = [];
  const rights = new Map<string, GivenRight>();
  const add = (token: string, delta: bigint) => sums.set(token, (sums.get(token) ?? 0n) + delta);
  for (const log of logs) {
    const token = log.address.toLowerCase();
    const [event, ...topics] = log.topics;
    try {
      if (event === TRANSFER && topics.length === 2) {
        const amount = BigInt(log.data);
        if (party(topics[0]!) === me) add(token, -amount);
        if (party(topics[1]!) === me) add(token, amount);
      } else if (event === TRANSFER && topics.length === 3) {
        const nft = { contract: getAddress(token), id: BigInt(topics[2]!), amount: 1n };
        if (party(topics[0]!) === me) nfts.push({ ...nft, incoming: false });
        if (party(topics[1]!) === me) nfts.push({ ...nft, incoming: true });
      } else if ((event === TRANSFER_SINGLE || event === TRANSFER_BATCH) && topics.length === 3) {
        const coder = AbiCoder.defaultAbiCoder();
        const [ids, amounts] =
          event === TRANSFER_SINGLE
            ? (coder.decode(['uint256', 'uint256'], log.data).map((value) => [value as bigint]) as [bigint[], bigint[]])
            : (coder.decode(['uint256[]', 'uint256[]'], log.data) as unknown as [bigint[], bigint[]]);
        ids.forEach((nft, i) => {
          const entry = { contract: getAddress(token), id: nft, amount: amounts[i] ?? 1n };
          if (party(topics[1]!) === me) nfts.push({ ...entry, incoming: false });
          if (party(topics[2]!) === me) nfts.push({ ...entry, incoming: true });
        });
      } else if (event === APPROVAL && topics.length === 2 && party(topics[0]!) === me) {
        // the last word counts: a token may be allowed and taken back within one transaction
        const spender = getAddress(party(topics[1]!));
        const amount = BigInt(log.data);
        if (amount > 0n) rights.set(`${token}:${spender}`, { token: getAddress(token), spender, amount });
        else rights.delete(`${token}:${spender}`);
      } else if (event === APPROVAL_FOR_ALL && topics.length === 2 && party(topics[0]!) === me) {
        const spender = getAddress(party(topics[1]!));
        if (BigInt(log.data) > 0n) rights.set(`${token}:${spender}`, { token: getAddress(token), spender });
        else rights.delete(`${token}:${spender}`);
      } else if (event === DEPOSIT && topics.length === 1 && party(topics[0]!) === me) {
        add(token, BigInt(log.data));
      } else if (event === WITHDRAWAL && topics.length === 1 && party(topics[0]!) === me) {
        add(token, -BigInt(log.data));
      }
    } catch {
      // an event that only has the name of a known one: not counted
    }
  }
  const changes = [...sums]
    .filter(([, delta]) => delta !== 0n)
    .map(([token, delta]): TokenChange => (token === COIN ? { delta } : { token: getAddress(token), delta }))
    .sort((a, b) => Number(a.delta > 0n) - Number(b.delta > 0n));
  return { changes, nfts, rights: [...rights.values()] };
}

/** The preview in words for the dialog: what goes, what comes, what would be allowed. `token` names a token. */
export async function previewWords(
  preview: TxPreview,
  token: (address: string | undefined) => Promise<{ symbol: string; decimals: number; usd?: number } | undefined>,
  amountText: (raw: bigint, decimals: number) => string,
  moneyText: (usd: number) => string,
): Promise<string[]> {
  if (preview.state === 'unknown') return ['Vorschau: gerade nicht möglich. Was die Transaktion bewegt, ist nicht geprüft.'];
  if (preview.state === 'fails') return [`Vorschau: Die Transaktion würde fehlschlagen${preview.reason ? ` (${preview.reason})` : ''} und nur Gas kosten.`];
  const words = async (change: TokenChange): Promise<string> => {
    const meta = await token(change.token).catch(() => undefined);
    const raw = change.delta < 0n ? -change.delta : change.delta;
    if (!meta) return `unbekannter Token ${change.token ?? ''}`.trim();
    const usd = meta.usd !== undefined ? ` (≈ ${moneyText((Number(raw) / 10 ** meta.decimals) * meta.usd)})` : '';
    // (anybody can name a token "USDC": without a price its address says which one it is)
    const which = change.token && meta.usd === undefined ? ` (Token ${change.token.slice(0, 6)}…${change.token.slice(-4)}, ohne Kurs)` : '';
    return `${amountText(raw, meta.decimals)} ${meta.symbol}${usd}${which}`;
  };
  const nft = (entry: NftChange) => `${entry.amount > 1n ? `${entry.amount}× ` : ''}NFT #${entry.id.toString().slice(0, 12)} von ${entry.contract.slice(0, 6)}…${entry.contract.slice(-4)}`;
  const gone = [...(await Promise.all(preview.changes.filter((change) => change.delta < 0n).map(words))), ...preview.nfts.filter((entry) => !entry.incoming).map(nft)];
  const got = [...(await Promise.all(preview.changes.filter((change) => change.delta > 0n).map(words))), ...preview.nfts.filter((entry) => entry.incoming).map(nft)];
  const lines = [];
  if (gone.length) lines.push(`Du gibst: ${gone.join(' + ')}`);
  if (got.length) lines.push(`Du bekommst: ${got.join(' + ')}`);
  if (!gone.length && !got.length) lines.push('Vorschau: bewegt nichts in deiner Wallet.');
  return lines;
}

/**
 * The rights a transaction really adds. A token also reports what is left of an old allowance each time some of it is
 * used: that is no new right. `before`: what the spender may take now (undefined: not readable, then it counts as new).
 */
export async function newRights(rights: readonly GivenRight[], before: (right: GivenRight) => Promise<bigint | boolean | undefined>): Promise<GivenRight[]> {
  const kept = await Promise.all(
    rights.map(async (right) => {
      const had = await before(right).catch(() => undefined);
      if (right.amount === undefined) return had !== true;
      return typeof had !== 'bigint' || right.amount > had;
    }),
  );
  return rights.filter((_, i) => kept[i]);
}

/** Something goes out and nothing at all comes back, although it is no plain transfer: worth a second look. */
export function onlyGives(preview: TxPreview): boolean {
  if (preview.state !== 'ok') return false;
  const out = preview.changes.some((change) => change.delta < 0n) || preview.nfts.some((nft) => !nft.incoming);
  const back = preview.changes.some((change) => change.delta > 0n) || preview.nfts.some((nft) => nft.incoming);
  return out && !back;
}

function party(topic: string): string {
  return `0x${topic.slice(-40)}`.toLowerCase();
}

function textOf(error: unknown): string {
  const e = error as { message?: string; error?: { message?: string }; info?: { error?: { message?: string } } };
  return `${e?.error?.message ?? ''} ${e?.info?.error?.message ?? ''} ${e?.message ?? ''}`;
}

function reasonOf(data: string | undefined, message: string | undefined): string | undefined {
  if (data?.startsWith('0x08c379a0')) {
    try {
      return String(AbiCoder.defaultAbiCoder().decode(['string'], `0x${data.slice(10)}`)[0]).slice(0, 160);
    } catch {
      // no readable reason
    }
  }
  const text = message?.replace(/^execution reverted:?\s*/i, '').trim();
  return text ? text.slice(0, 160) : undefined;
}

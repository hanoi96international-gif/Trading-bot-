// The book of an account's NFTs: what the explorer names, what the chain confirms, and what stays when either is silent.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { Interface } from 'ethers';
import { NftBook } from '../src/app/nft-book.ts';
import { groupOf } from '../src/app/nft-ui.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import type { HttpResponse } from '../src/http.ts';
import { nftTitle } from '../src/nfts.ts';
import { useDelay } from '../src/timers.ts';

const ME = '0x1111111111111111111111111111111111111111';
const CATS = '0x2222222222222222222222222222222222222222';
const CARDS = '0x3333333333333333333333333333333333333333';
const FOLDER = 'QmeSjSinHpPnmXmspMjwiXyN6zS4E9zccariGR3jxcaWtq';
const abi = new Interface([
  'function ownerOf(uint256 id) view returns (address)',
  'function balanceOf(address owner, uint256 id) view returns (uint256)',
  'function tokenURI(uint256 id) view returns (string)',
  'function uri(uint256 id) view returns (string)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function supportsInterface(bytes4 id) view returns (bool)',
]);

beforeEach(() => useDelay(() => Promise.resolve()));
afterEach(() => useDelay(undefined));

function world() {
  const state = {
    /** Owner per number of the cats, how many of the cards. */
    cats: new Map<string, string>([['1', ME], ['2', '0x9999999999999999999999999999999999999999']]),
    cards: new Map<string, bigint>([['3', 5n]]),
    node: true,
    explorer: 200 as number,
    asked: [] as string[],
    /** What the last file was asked for as. */
    accept: undefined as string | undefined,
    files: new Map<string, string>([[`https://ipfs.filebase.io/ipfs/${FOLDER}/1`, JSON.stringify({ name: 'Minka', image: `ipfs://${FOLDER}/1.png` })]]),
  };
  const call = (to: string, data: string): string | undefined => {
    const parsed = abi.parseTransaction({ data });
    // (no Multicall3 on this chain: every call goes on its own)
    if (!parsed) return '0x';
    const id = String(parsed.args[parsed.args.length - 1] ?? '');
    const result = (...values: unknown[]) => abi.encodeFunctionResult(parsed.name, values);
    if (parsed.name === 'supportsInterface') return result(to === CARDS);
    if (parsed.name === 'name') return result('Beispiel-Katzen');
    if (parsed.name === 'symbol') return result('KATZE');
    if (parsed.name === 'ownerOf') return state.cats.has(id) ? result(state.cats.get(id)) : undefined;
    if (parsed.name === 'balanceOf') return result(state.cards.get(id) ?? 0n);
    return parsed.name === 'uri' ? result('https://cards.example.org/{id}.json') : result(`ipfs://${FOLDER}/${id}`);
  };
  const post = async (_url: string, body: string): Promise<HttpResponse> => {
    if (!state.node) throw new Error('timeout');
    const answer = ({ id, method, params }: { id: number; method: string; params: [{ to: string; data: string }] }) => {
      if (method !== 'eth_call') return { jsonrpc: '2.0', id, result: method === 'eth_chainId' ? '0x2105' : '0x1' };
      const said = call(params[0].to.toLowerCase(), params[0].data);
      return said === undefined ? { jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: '0x' } } : { jsonrpc: '2.0', id, result: said };
    };
    const json = JSON.parse(body);
    return { status: 200, body: JSON.stringify(Array.isArray(json) ? json.map(answer) : answer(json)) };
  };
  const provider = new PostRpcProvider('https://node.example', post, 8453n);
  const wallet = { provider: () => provider } as unknown as WalletHome;
  const kept = new Map<string, string>();
  const row = (contractAddress: string, tokenID: string, tokenName: string) => ({ contractAddress, tokenID, tokenName, tokenSymbol: 'X', to: ME });
  const make = () =>
    new NftBook({
      storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value) } as never,
      chains: () => ['8453', '4663'],
      changed: () => undefined,
      request: async ({ url, headers }) => {
        state.asked.push(url);
        if (url.startsWith('https://ipfs.')) state.accept = headers?.accept;
        if (url.startsWith('https://ipfs.')) return state.files.has(url) ? { status: 200, body: state.files.get(url)! } : { status: 504, body: '' };
        if (state.explorer !== 200) return { status: state.explorer, body: '' };
        if (url.includes('/evm/4663/')) return { status: 404, body: 'chain not found' };
        const result = url.includes('tokennfttx') ? [row(CATS, '1', 'Beispiel-Katzen'), row(CATS, '2', 'Beispiel-Katzen'), row(CATS, '77', 'Beispiel-Katzen')] : [row(CARDS, '3', 'Karten')];
        return { status: 200, body: JSON.stringify({ status: '1', result }) };
      },
    });
  return { state, wallet, make, kept };
}

test('Buch der NFTs: der Explorer nennt sie, die Chain bestätigt, was noch da ist', async () => {
  const { state, wallet, make } = world();
  const book = make();
  await book.read(wallet, ME);
  const { items, unknown, silent, at } = book.of(ME);
  // (2 belongs to somebody else by now, 77 was burnt)
  assert.deepEqual(items.map((nft) => [nft.id, nft.kind, nft.amount]), [['1', '721', undefined], ['3', '1155', '5']]);
  assert.deepEqual([unknown, silent], [['4663'], []]);
  assert.ok(at && at > 0);
  assert.equal(state.asked.filter((url) => url.includes('/evm/4663/')).length, 1, 'eine unbekannte Chain wird nicht ein zweites Mal gefragt');
  // fresh: no second question within ten minutes, unless the user wants it
  const before = state.asked.length;
  await book.read(wallet, ME);
  assert.equal(state.asked.length, before);
  state.cats.set('1', CATS);
  await book.read(wallet, ME, true);
  assert.deepEqual(book.of(ME).items.map((nft) => nft.id), ['3'], 'verschickt: weg');
});

test('Schweigt der Explorer oder der Knoten, bleibt stehen, was bekannt ist', async () => {
  const { state, wallet, make } = world();
  const book = make();
  await book.read(wallet, ME);
  state.explorer = 429;
  await book.read(wallet, ME, true);
  assert.equal(book.of(ME).items.length, 2);
  assert.equal(book.of(ME).busy, true);
  assert.deepEqual(book.of(ME).silent, ['8453', '4663']);
  // no chain is asked in vain once the explorer has enough
  assert.ok(state.asked.length < 12, String(state.asked.length));
  state.explorer = 200;
  state.node = false;
  await book.read(wallet, ME, true);
  assert.equal(book.of(ME).items.length, 2, 'ohne Antwort der Chain verschwindet nichts');
  assert.ok(book.of(ME).silent.includes('8453'));
  // over a restart without a net
  const again = make();
  assert.deepEqual(again.of(ME).items.map((nft) => nft.id), ['1', '3']);
});

test('Daten eines NFTs: über das Gateway, einmal; auf fremder Seite wird nicht gefragt', async () => {
  const { state, wallet, make } = world();
  const book = make();
  await book.read(wallet, ME);
  const [cat, card] = book.of(ME).items;
  const [data] = await Promise.all([book.look(cat!, wallet), book.look(cat!, wallet)]);
  assert.equal(nftTitle(cat!, data), 'Minka');
  assert.equal(data.image, `ipfs://${FOLDER}/1.png`);
  assert.equal(state.asked.filter((url) => url.includes('ipfs')).length, 1);
  assert.equal(state.accept, '*/*', 'für „application/json“ packt Arweave die Weiterleitung in eine eigene Antwort');
  const foreign = await book.look(card!, wallet);
  assert.equal(foreign.elsewhere, 'cards.example.org');
  assert.ok(!state.asked.some((url) => url.includes('cards.example.org')));
  assert.equal(make().known(cat!)?.name, 'Minka', 'auch nach einem Neustart bekannt');
  // the gateway does not answer: asked again next time, nothing kept
  state.cats.set('5', ME);
  const lone = { ...cat!, id: '5' };
  await assert.rejects(book.look(lone, wallet), /HTTP 504/);
  assert.equal(book.known(lone), undefined);
});

test('Von Hand eintragen: nur, was der Wallet gehört; gesendet: aus der Liste', async () => {
  const { state, wallet, make } = world();
  state.explorer = 503;
  const book = make();
  await assert.rejects(book.add(wallet, ME, '8453', 'keine Adresse', '1'), /keine Adresse/);
  await assert.rejects(book.add(wallet, ME, '8453', CATS, 'eins'), /nur aus Ziffern/);
  await assert.rejects(book.add(wallet, ME, '8453', CATS, '2'), /nicht in diesem Konto/);
  const cat = await book.add(wallet, ME, '8453', CATS, '#1');
  assert.deepEqual([cat.kind, cat.collection, cat.symbol], ['721', 'Beispiel-Katzen', 'KATZE']);
  const cards = await book.add(wallet, ME, '8453', CARDS, '3');
  assert.deepEqual([cards.kind, cards.amount], ['1155', '5']);
  await book.read(wallet, ME, true);
  assert.equal(book.of(ME).items.length, 2, 'bleibt auch ohne Explorer');
  book.sent(ME, cards, 2n);
  assert.equal(book.of(ME).items.find((nft) => nft.id === '3')?.amount, '3');
  book.sent(ME, cat, 1n);
  assert.deepEqual(book.of(ME).items.map((nft) => nft.id), ['3']);
  state.node = false;
  await assert.rejects(book.add(wallet, ME, '8453', CATS, '1'), /antwortet gerade nicht/);
});

test('Gruppen: Position, Köder und alles andere', () => {
  const nft = { chainId: '8453', contract: CATS, id: '1', kind: '721' as const };
  assert.equal(groupOf({ ...nft, collection: 'Uniswap V3 Positions NFT-V1' }), 'positions');
  assert.equal(groupOf({ ...nft, collection: 'Claim your reward' }), 'bait');
  assert.equal(groupOf({ ...nft, collection: 'Beispiel-Katzen' }), 'nfts');
  // what it is comes out only when it is read
  assert.equal(groupOf({ ...nft, collection: 'Karten' }, { name: '$5000 at reward.example.com', traits: [] }), 'bait');
});

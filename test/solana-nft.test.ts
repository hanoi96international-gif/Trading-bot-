// NFTs on Solana: what the node's list says, and that a wrong or protected one is never signed. The transfers
// themselves are simulated against mainnet by scripts/solana-nft-check.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SolanaMock } from '../e2e/solana-mock.ts';
import { SolanaTokens, SolanaWallet } from '../src/app/solana-wallet.ts';
import { looksLikeBait, nftSource } from '../src/nfts.ts';
import { decodeBase58, encodeBase58, publicKeyBytes } from '../src/solana/base.ts';
import { keypairFromSecret } from '../src/solana/keys.ts';
import { BUBBLEGUM_PROGRAM, CORE_PROGRAM, METADATA_PROGRAM, canopyDepth, parseAssets, parseProof, ruleSetOf, transferCompressed, transferCore } from '../src/solana/nft.ts';
import { TOKEN_ACCOUNT_RENT } from '../src/solana/programs.ts';
import { SolanaRpc } from '../src/solana/rpc.ts';
import { orcaPositionAddress } from '../src/solana/whirlpool.ts';

const key = (n: number) => encodeBase58(new Uint8Array(32).fill(n));
const pair = keypairFromSecret(new Uint8Array(32).fill(7));
const TO = keypairFromSecret(new Uint8Array(32).fill(8)).address;

test('Liste des Knotens: fünf Arten, was keines ist, fällt heraus', () => {
  const item = (extra: Record<string, unknown>) => ({ content: { metadata: { name: 'Eins', symbol: 'E' }, links: { image: 'https://arweave.net/x' }, json_uri: '' }, ownership: { owner: pair.address, frozen: false }, compression: { compressed: false }, ...extra });
  const { nfts, count } = parseAssets({
    items: [
      item({ id: key(1), interface: 'V1_NFT', token_info: { decimals: 0, balance: 1, token_program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' } }),
      item({ id: key(2), interface: 'ProgrammableNFT', ownership: { owner: pair.address, frozen: true }, token_info: { decimals: 0 } }),
      item({ id: key(3), interface: 'MplCoreAsset', grouping: [{ group_key: 'collection', group_value: key(9), collection_metadata: { name: 'Sammlung\u202e' } }] }),
      item({ id: key(4), interface: 'V1_NFT', compression: { compressed: true, tree: key(10), leaf_id: 5, data_hash: key(11), creator_hash: key(12) } }),
      item({ id: key(5), interface: 'MplBubblegumV2', ownership: { owner: pair.address, non_transferable: true }, compression: { compressed: true, tree: key(10), leaf_id: 6, data_hash: key(11), creator_hash: key(12), asset_data_hash: key(13), flags: 0 } }),
      item({ id: key(6), interface: 'FungibleToken', token_info: { decimals: 6 } }),
      item({ id: key(7), interface: 'FungibleAsset', token_info: { decimals: 9 } }),
      item({ id: key(8), interface: 'V1_NFT', burnt: true }),
      { interface: 'V1_NFT' },
      null,
    ],
  });
  assert.equal(count, 10);
  assert.deepEqual(nfts.map((nft) => nft.kind), ['spl', 'programmable', 'core', 'compressed', 'compressed']);
  // (a programmable one is frozen by design: its own program moves it)
  assert.deepEqual(nfts.map((nft) => nft.frozen ?? false), [false, false, false, false, true]);
  assert.deepEqual([nfts[2]!.collection, nfts[2]!.collectionId], ['Sammlung', key(9)]);
  assert.deepEqual([nfts[3]!.tree?.v2, nfts[4]!.tree?.v2, nfts[4]!.tree?.assetDataHash], [false, true, key(13)]);
  assert.throws(() => parseAssets({ message: 'nein' }), /unerwartete Antwort/);
  // letters of another alphabet in a known name ("Bоnkеr" with a Cyrillic о)
  assert.ok(looksLikeBait({ name: 'Bоnkеr #2030' }));
  assert.equal(nftSource('https://arweave.net/sSLoyQddyzyjPmq-tpF8QuVnnKCdoygUWd_IXi-AJUs?ext=png')?.kind, 'gateway');
});

test('Bausteine der Übertragung: Beweis, Baum, Regelwerk', () => {
  assert.deepEqual(parseProof({ root: key(1), proof: [key(2)] }), { root: key(1), proof: [key(2)] });
  assert.throws(() => parseProof({ root: key(1), proof: [] }), /unerwartete Antwort/);
  // a tree of depth 14 with 64 buffers and without canopy, and one that keeps the upper 11 levels
  const head = new Uint8Array(56);
  new DataView(head.buffer).setUint32(2, 64, true);
  new DataView(head.buffer).setUint32(6, 14, true);
  const bare = 56 + 24 + 65 * (40 + 32 * 14);
  assert.equal(canopyDepth(head, bare), 0);
  assert.equal(canopyDepth(head, bare + 32 * (2 ** 12 - 2)), 11);
  const tree = { address: key(10), leaf: 5, dataHash: key(11), creatorHash: key(12), v2: false };
  const proof = { root: key(1), proof: Array.from({ length: 14 }, (_, i) => key(20 + i)) };
  const first = transferCompressed(pair.address, TO, tree, proof, 11);
  assert.equal(first.programId, BUBBLEGUM_PROGRAM);
  assert.deepEqual(first.keys.slice(8).map((entry) => entry.pubkey), [key(20), key(21), key(22)], 'nur die unteren drei, den Rest hat der Baum');
  // (the function's name as Anchor hashes it: "transfer")
  assert.deepEqual([...first.data.slice(0, 8)], [163, 52, 200, 231, 140, 3, 69, 186]);
  // every instruction asks for the owner's signature alone
  for (const entry of [...first.keys, ...transferCore(pair.address, TO, key(3), key(9)).keys]) assert.ok(!entry.isSigner || entry.pubkey === pair.address);
  // metadata with a rule set, and one without
  const text = (value: string) => [value.length, 0, 0, 0, ...new TextEncoder().encode(value)];
  const metadata = (config: number[]) => Uint8Array.from([4, ...new Uint8Array(64), ...text('Seele'), ...text('S'), ...text('https://x'), 0, 0, 1, 1, 0, 0, 0, ...new Uint8Array(34), 1, 1, 1, 255, 1, 4, 1, 1, ...new Uint8Array(32), 0, 0, ...config, ...new Uint8Array(20)]);
  assert.equal(ruleSetOf(metadata([1, 0, 1, ...decodeBase58(key(77))])), key(77));
  assert.equal(ruleSetOf(metadata([1, 0, 0])), undefined);
  assert.equal(ruleSetOf(metadata([0])), undefined);
  assert.equal(METADATA_PROGRAM.length, 43);
});

function wallet() {
  const chain = new SolanaMock();
  chain.setLamports(pair.address, 50_000_000n);
  const rpc = new SolanaRpc(async (_url, body) => ({ status: 200, body: chain.handle(body) }), ['https://node.example']);
  return { chain, wallet: new SolanaWallet(rpc, new SolanaTokens(undefined), pair) };
}

test('Senden: ein gewöhnliches NFT und ein Core-NFT kommen an, mit den Kosten vorher', async () => {
  const { chain, wallet: own } = wallet();
  const [mint, asset] = [key(31), key(32)];
  chain.addMint(mint, 0);
  chain.setTokens(pair.address, mint, 1n);
  chain.setAccount(asset, { lamports: 3_000_000n, owner: CORE_PROGRAM, data: Uint8Array.from([1, ...publicKeyBytes(pair.address), ...new Uint8Array(20)]) });
  chain.assets.push({ id: mint, interface: 'V1_NFT', content: { metadata: { name: 'Karte' } }, ownership: { owner: pair.address }, token_info: { decimals: 0, balance: 1 } } as never, { id: asset, interface: 'MplCoreAsset', content: { metadata: { name: 'Kern' } }, ownership: { owner: pair.address } } as never);
  const { nfts, more } = await own.nfts();
  assert.deepEqual([nfts.length, more], [2, false]);
  const plan = await own.prepareNftSend(nfts[0]!, 'Karte', TO);
  assert.deepEqual([plan.what, plan.createsAccount], ['Karte', true]);
  assert.ok(plan.costLamports >= TOKEN_ACCOUNT_RENT && plan.costLamports < TOKEN_ACCOUNT_RENT + 20_000n);
  await own.send(plan);
  assert.equal(chain.tokenBalance(TO, mint), 1n);
  const core = await own.prepareNftSend(nfts[1]!, 'Kern', TO);
  assert.equal(core.createsAccount, false);
  await own.send(core);
  assert.equal(encodeBase58(chain.data(asset).slice(1, 33)), TO);
  assert.equal((await own.nfts()).nfts.length, 0);
  await assert.rejects(own.prepareNftSend(nfts[0]!, 'Karte', TO), /nicht \(mehr\) in dieser Wallet/);
});

test('Senden: Position, gesperrtes NFT, falsche Adresse und zu wenig SOL werden abgelehnt', async () => {
  const { chain, wallet: own } = wallet();
  const mint = key(33);
  chain.addMint(mint, 0);
  chain.setTokens(pair.address, mint, 1n);
  const nft = { chainId: '792703809', contract: mint, id: '', kind: 'spl' as const, name: 'Urkunde', program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' };
  await assert.rejects(own.prepareNftSend(nft, 'Urkunde', 'keine Adresse'), /keine Solana-Adresse/);
  await assert.rejects(own.prepareNftSend(nft, 'Urkunde', pair.address), /die eigene Adresse/);
  await assert.rejects(own.prepareNftSend(nft, 'Urkunde', mint), /Adresse des NFTs selbst/);
  await assert.rejects(own.prepareNftSend({ ...nft, frozen: true }, 'Urkunde', TO), /gesperrt/);
  await assert.rejects(own.prepareNftSend({ ...nft, amount: '3' }, 'Urkunde', TO, '4'), /So viele hat die Wallet nicht/);
  await assert.rejects(own.prepareNftSend({ ...nft, name: 'Orca Whirlpool Position' }, 'x', TO), /Liquiditätsposition/);
  // a position under a name that says nothing: the program knows it
  chain.setAccount(orcaPositionAddress(mint), { lamports: 1n, owner: key(1), data: new Uint8Array(216) });
  await assert.rejects(own.prepareNftSend(nft, 'Urkunde', TO), /Liquiditätsposition/);
  const poor = wallet();
  poor.chain.setLamports(pair.address, 100_000n);
  poor.chain.addMint(mint, 0);
  poor.chain.setTokens(pair.address, mint, 1n);
  await assert.rejects(poor.wallet.prepareNftSend(nft, 'Urkunde', TO), /Zu wenig SOL/);
  assert.equal(chain.landed.length + poor.chain.landed.length, 0);
});

// NFTs of a Solana wallet: the list comes from the official node (getAssetsByOwner, without a key), and each of the
// five ways an NFT can exist there has its own transfer. All of them were simulated against mainnet on 26.12.2026
// (scripts/solana-nft-check.ts), nothing here signs or sends.
import { getBytes, sha256 } from 'ethers';
import { SOLANA_RELAY_ID } from '../chains.ts';
import { type Nft, cleanName } from '../nfts.ts';
import { concatBytes, encodeBase58, findProgramAddress, publicKeyBytes, u64Bytes } from './base.ts';
import { ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM, associatedTokenAddress, createAssociatedTokenAccountIdempotent, isTokenProgram, transferChecked } from './programs.ts';
import type { Instruction } from './tx.ts';

export const CORE_PROGRAM = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
export const METADATA_PROGRAM = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
export const BUBBLEGUM_PROGRAM = 'BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY';
const COMPRESSION_PROGRAM = 'cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK';
const NOOP_PROGRAM = 'noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV';
const COMPRESSION_V2_PROGRAM = 'mcmt6YrQEMKw8Mw43FmpRLmf7BqRnFMKmAcbxE3xkAW';
const NOOP_V2_PROGRAM = 'mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3';
const RULES_PROGRAM = 'auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg';
const INSTRUCTIONS_SYSVAR = 'Sysvar1nstructions1111111111111111111111111';
/** Programs that transfer an NFT, besides those of a transfer of tokens. */
export const NFT_PROGRAMS = [CORE_PROGRAM, METADATA_PROGRAM, BUBBLEGUM_PROGRAM];

/** What a transfer needs besides the asset's address. */
export interface SolanaNft extends Nft {
  /** Core: the collection it belongs to. */
  collectionId?: string;
  /** Token program (spl, programmable). */
  program?: string;
  /** Compressed: version 2 of Bubblegum has a transfer of its own. */
  tree?: { address: string; leaf: number; dataHash: string; creatorHash: string; assetDataHash?: string; flags?: number; v2: boolean; delegate?: string; core?: string };
}

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});
const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/** Kinds of the list that are no NFT for the user (the wallet's token list has fungible ones). */
const NOT_NFT = new Set(['MplCoreCollection', 'FungibleToken', 'Identity', 'Executable']);

/** The assets of the node's answer (Digital Asset Standard), positions and everything else, as one list. */
export function parseAssets(result: unknown): { nfts: SolanaNft[]; count: number } {
  const items = obj(result).items;
  if (!Array.isArray(items)) throw new Error('unerwartete Antwort');
  const nfts: SolanaNft[] = [];
  for (const raw of items) {
    const item = obj(raw);
    const id = str(item.id);
    const type = str(item.interface) ?? '';
    const token = obj(item.token_info);
    if (!id || item.burnt === true || NOT_NFT.has(type)) continue;
    // (a "FungibleAsset" without decimals is a card or an item of a game; with decimals it is a token)
    if (typeof token.decimals === 'number' && token.decimals > 0) continue;
    const content = obj(item.content);
    const meta = obj(content.metadata);
    const compression = obj(item.compression);
    const ownership = obj(item.ownership);
    const compressed = compression.compressed === true;
    const group = (Array.isArray(item.grouping) ? item.grouping : []).map(obj).find((entry) => entry.group_key === 'collection');
    const collection = cleanName(str(obj(group?.collection_metadata).name) ?? '');
    const kind = compressed ? 'compressed' : type === 'MplCoreAsset' ? 'core' : type === 'ProgrammableNFT' ? 'programmable' : 'spl';
    const files = (Array.isArray(content.files) ? content.files : []).map(obj);
    const image = str(obj(content.links).image) ?? str(files.find((file) => /^image\//.test(str(file.mime) ?? ''))?.uri);
    const [name, symbol, description] = [cleanName(str(meta.name) ?? '', 80), cleanName(str(meta.symbol) ?? '', 24), cleanName(str(meta.description) ?? '', 600)];
    const balance = typeof token.balance === 'number' ? token.balance : 1;
    const v2 = type === 'MplBubblegumV2';
    nfts.push({
      chainId: SOLANA_RELAY_ID,
      contract: id,
      id: '',
      kind,
      ...(name ? { name } : {}),
      ...(symbol ? { symbol } : {}),
      ...(collection ? { collection } : {}),
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
      ...(str(content.json_uri) ? { uri: str(content.json_uri) } : {}),
      ...(balance > 1 ? { amount: String(balance) } : {}),
      // (a programmable one is always frozen and moved by its own program)
      ...(kind !== 'programmable' && (ownership.frozen === true || ownership.non_transferable === true) ? { frozen: true } : {}),
      ...(kind === 'core' && str(group?.group_value) ? { collectionId: str(group!.group_value) } : {}),
      ...(kind === 'spl' || kind === 'programmable' ? { program: str(token.token_program) ?? TOKEN_PROGRAM } : {}),
      ...(compressed && str(compression.tree)
        ? {
            tree: {
              address: str(compression.tree)!,
              leaf: Number(compression.leaf_id),
              dataHash: str(compression.data_hash) ?? '',
              creatorHash: str(compression.creator_hash) ?? '',
              v2,
              ...(str(compression.asset_data_hash) ? { assetDataHash: str(compression.asset_data_hash) } : {}),
              ...(typeof compression.flags === 'number' ? { flags: compression.flags } : {}),
              ...(str(ownership.delegate) ? { delegate: str(ownership.delegate) } : {}),
              ...(v2 && str(group?.group_value) ? { core: str(group!.group_value) } : {}),
            },
          }
        : {}),
    });
  }
  return { nfts, count: items.length };
}

const key = (pubkey: string, isWritable = false, isSigner = false) => ({ pubkey, isSigner, isWritable });

/** An ordinary NFT: a token with one unit. */
export function transferToken(owner: string, to: string, mint: string, program: string, source: string, amount: bigint): Instruction[] {
  if (!isTokenProgram(program)) throw new Error('unbekanntes Token-Programm');
  return [createAssociatedTokenAccountIdempotent(owner, to, mint, program), transferChecked(source, mint, associatedTokenAddress(to, mint, program), owner, amount, 0, program)];
}

/** Metaplex Core, TransferV1: the asset is one account, no token account is needed. (A missing account is named by the program itself.) */
export function transferCore(owner: string, to: string, asset: string, collection?: string): Instruction {
  return {
    programId: CORE_PROGRAM,
    keys: [key(asset, true), key(collection ?? CORE_PROGRAM), key(owner, true, true), key(owner, false, true), key(to), key(SYSTEM_PROGRAM), key(CORE_PROGRAM)],
    // no proof of a compressed asset
    data: Uint8Array.of(14, 0),
  };
}

const pda = (seeds: Uint8Array[], program: string): string => findProgramAddress(seeds, program)[0];
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

export function metadataAddress(mint: string): string {
  return pda([ascii('metadata'), publicKeyBytes(METADATA_PROGRAM), publicKeyBytes(mint)], METADATA_PROGRAM);
}

/** The rule set of a programmable NFT, from its metadata account (undefined: it has none). */
export function ruleSetOf(data: Uint8Array): string | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 65;
  const skipText = () => {
    at += 4 + view.getUint32(at, true);
  };
  const option = (size: number) => {
    at += 1 + (data[at] === 1 ? size : 0);
  };
  skipText();
  skipText();
  skipText();
  at += 2;
  // creators: 34 bytes each
  if (data[at] === 1) at += 5 + 34 * view.getUint32(at + 1, true);
  else at += 1;
  at += 2;
  option(1); // edition nonce
  option(1); // token standard
  option(33); // collection
  option(17); // uses
  option(9); // collection details
  // programmable config: V1 with the rule set
  if (data[at] !== 1 || data[at + 1] !== 0 || data[at + 2] !== 1) return undefined;
  return encodeBase58(data.slice(at + 3, at + 35));
}

/** Programmable NFT (Token Metadata, TransferV1): its program moves it, by the rules of its collection. */
export function transferProgrammable(owner: string, to: string, mint: string, program: string, source: string, ruleSet?: string): Instruction[] {
  const destination = associatedTokenAddress(to, mint, program);
  const seeds = [ascii('metadata'), publicKeyBytes(METADATA_PROGRAM), publicKeyBytes(mint)];
  const record = (account: string) => pda([...seeds, ascii('token_record'), publicKeyBytes(account)], METADATA_PROGRAM);
  return [
    createAssociatedTokenAccountIdempotent(owner, to, mint, program),
    {
      programId: METADATA_PROGRAM,
      keys: [
        key(source, true),
        key(owner),
        key(destination, true),
        key(to),
        key(mint),
        key(metadataAddress(mint), true),
        key(pda([...seeds, ascii('edition')], METADATA_PROGRAM)),
        key(record(source), true),
        key(record(destination), true),
        key(owner, false, true),
        key(owner, true, true),
        key(SYSTEM_PROGRAM),
        key(INSTRUCTIONS_SYSVAR),
        key(program),
        key(ASSOCIATED_TOKEN_PROGRAM),
        key(ruleSet ? RULES_PROGRAM : METADATA_PROGRAM),
        key(ruleSet ?? METADATA_PROGRAM),
      ],
      // Transfer, V1, one, no data for the rules
      data: concatBytes(Uint8Array.of(49, 0), u64Bytes(1n), Uint8Array.of(0)),
    },
  ];
}

export interface TreeProof {
  root: string;
  proof: string[];
}

export function parseProof(result: unknown): TreeProof {
  const { root, proof } = obj(result);
  if (typeof root !== 'string' || !Array.isArray(proof) || !proof.length || !proof.every((node) => typeof node === 'string')) throw new Error('unerwartete Antwort');
  return { root, proof: proof as string[] };
}

/** How many of the last nodes of a proof the tree's account keeps itself (its "canopy"), from its first bytes and its size. */
export function canopyDepth(head: Uint8Array, size: number): number {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const [buffers, depth] = [view.getUint32(2, true), view.getUint32(6, true)];
  const canopy = size - 56 - 24 - (buffers + 1) * (40 + 32 * depth);
  return canopy > 0 ? Math.round(Math.log2(canopy / 32 + 2)) - 1 : 0;
}

/** What an Anchor program calls its function by: the first eight bytes of its name's hash. */
const anchor = (name: string): Uint8Array => getBytes(sha256(ascii(`global:${name}`))).slice(0, 8);
const u32Bytes = (value: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
};

/** A compressed NFT (Bubblegum): only a leaf of a tree changes, with the way from it to the root as proof. */
export function transferCompressed(owner: string, to: string, tree: NonNullable<SolanaNft['tree']>, { root, proof }: TreeProof, canopy: number): Instruction {
  const config = pda([publicKeyBytes(tree.address)], BUBBLEGUM_PROGRAM);
  const way = proof.slice(0, Math.max(0, proof.length - canopy)).map((node) => key(node));
  const hashes = [root, tree.dataHash, tree.creatorHash].map((hash) => publicKeyBytes(hash));
  const place = [u64Bytes(BigInt(tree.leaf)), u32Bytes(tree.leaf)];
  const delegate = tree.delegate ?? owner;
  if (tree.v2) {
    return {
      programId: BUBBLEGUM_PROGRAM,
      keys: [
        key(config, true),
        key(owner, true, true),
        key(owner, false, true),
        key(owner),
        key(delegate),
        key(to),
        key(tree.address, true),
        key(tree.core ?? BUBBLEGUM_PROGRAM),
        key(NOOP_V2_PROGRAM),
        key(COMPRESSION_V2_PROGRAM),
        key(SYSTEM_PROGRAM),
        ...way,
      ],
      data: concatBytes(
        anchor('transfer_v2'),
        ...hashes,
        ...(tree.assetDataHash ? [Uint8Array.of(1), publicKeyBytes(tree.assetDataHash)] : [Uint8Array.of(0)]),
        ...(tree.flags === undefined ? [Uint8Array.of(0)] : [Uint8Array.of(1, tree.flags)]),
        ...place,
      ),
    };
  }
  return {
    programId: BUBBLEGUM_PROGRAM,
    keys: [key(config), key(owner, true, true), key(delegate), key(to), key(tree.address, true), key(NOOP_PROGRAM), key(COMPRESSION_PROGRAM), key(SYSTEM_PROGRAM), ...way],
    data: concatBytes(anchor('transfer'), ...hashes, ...place),
  };
}

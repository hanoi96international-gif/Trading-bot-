// What it takes to send one NFT of a Solana wallet: reads what its kind needs (proof, rule set, accounts) and returns
// the instructions with their highest cost. The wallet signs them only after a simulation (src/app/solana-wallet.ts).
import { decodeBase64 } from './base.ts';
import { type SolanaNft, canopyDepth, metadataAddress, parseProof, ruleSetOf, transferCompressed, transferCore, transferProgrammable, transferToken } from './nft.ts';
import { TOKEN_ACCOUNT_RENT, associatedTokenAddress, parseTokenAccount, setComputeUnitLimit, setComputeUnitPrice } from './programs.ts';
import { raydiumPositionAddress } from './raydium-clmm.ts';
import type { SolanaRpc } from './rpc.ts';
import type { Instruction } from './tx.ts';
import { orcaPositionAddress } from './whirlpool.ts';

/** Computing a transfer may take at most; priced like the app's other transfers. */
const UNITS = 400_000;
const UNIT_PRICE = 20_000n;
/** The record a programmable NFT gets for its new account (47 bytes, rent exempt). */
const RECORD_RENT = 1_500_000n;
/** Bubblegum's own fee for a transfer of version 2: 6,000 lamports on 26.12.2026, with room for a little more. */
const TREE_FEE = 20_000n;

export interface NftTransfer {
  instructions: Instruction[];
  /** Accounts the receiver gets with it and a program's own fee, paid by the sender, in lamports at most. */
  cost: bigint;
  /** The wallet's token accounts it moves something out of. */
  sources: string[];
}

export class NftTransferError extends Error {}

export const POSITION_STAYS = 'Das ist eine Liquiditätsposition: Mit ihr ginge das Geld darin weg. Auflösen oder umziehen kannst du sie im Reiter Positionen.';

export async function nftTransfer(rpc: SolanaRpc, owner: string, to: string, nft: SolanaNft, amount = 1n): Promise<NftTransfer> {
  const budget = [setComputeUnitLimit(UNITS), setComputeUnitPrice(UNIT_PRICE)];
  if (nft.kind === 'core') return { instructions: [...budget, transferCore(owner, to, nft.contract, nft.collectionId)], cost: 0n, sources: [] };
  if (nft.kind === 'compressed') {
    if (!nft.tree) throw new NftTransferError('Der Knoten nennt den Baum dieses NFTs nicht.');
    const [proof, tree] = await Promise.all([
      rpc.ask('getAssetProof', { id: nft.contract }).then(parseProof),
      rpc.call<{ value: { data: [string, string]; space?: number } | null }>('getAccountInfo', [nft.tree.address, { encoding: 'base64', dataSlice: { offset: 0, length: 56 } }], (r) => typeof r === 'object' && r !== null && 'value' in r),
    ]);
    if (!tree.value || typeof tree.value.space !== 'number') throw new NftTransferError('Der Baum dieses NFTs ist gerade nicht lesbar.');
    return { instructions: [...budget, transferCompressed(owner, to, nft.tree, proof, canopyDepth(decodeBase64(tree.value.data[0]), tree.value.space))], cost: nft.tree.v2 ? TREE_FEE : 0n, sources: [] };
  }
  const program = nft.program!;
  const mint = nft.contract;
  const [usual, there] = [associatedTokenAddress(owner, mint, program), associatedTokenAddress(to, mint, program)];
  const [own, theirs, metadata, orca, raydium] = await rpc.accounts([usual, there, metadataAddress(mint), orcaPositionAddress(mint), raydiumPositionAddress(mint)]);
  // (whatever its name says)
  if (orca || raydium) throw new NftTransferError(POSITION_STAYS);
  let source = usual;
  if (!own || (parseTokenAccount(own.data)?.amount ?? 0n) < amount) {
    // (in an account of its own: some old wallets made them so)
    const held = (await rpc.tokenHoldings(owner)).find((holding) => holding.mint === mint && holding.amount >= amount);
    if (!held) throw new NftTransferError('Dieses NFT liegt nicht (mehr) in dieser Wallet.');
    source = held.account;
  }
  const rent = theirs ? 0n : TOKEN_ACCOUNT_RENT;
  if (nft.kind === 'programmable') {
    if (!metadata) throw new NftTransferError('Die Angaben dieses NFTs sind gerade nicht lesbar.');
    return { instructions: [...budget, ...transferProgrammable(owner, to, mint, program, source, ruleSetOf(metadata.data))], cost: rent + RECORD_RENT, sources: [source] };
  }
  return { instructions: [...budget, ...transferToken(owner, to, mint, program, source, amount)], cost: rent, sources: [source] };
}

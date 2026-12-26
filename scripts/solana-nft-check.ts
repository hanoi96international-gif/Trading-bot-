// Simulates the transfer of real NFTs on Solana mainnet, a few of each kind, with the wallet's own check (nothing is
// signed or sent; the key is made up):
//   NODE_USE_ENV_PROXY=1 KINDS=core,programmable npx tsx scripts/solana-nft-check.ts [address with NFTs …]
// (KINDS is optional; the node allows few questions per second, so the script takes its time)
import { SolanaTokens, SolanaWallet } from '../src/app/solana-wallet.ts';
import { fetchPost } from '../src/http.ts';
import { isPosition, looksLikeBait, nftTitle } from '../src/nfts.ts';
import type { SolanaKeypair } from '../src/solana/keys.ts';
import type { SolanaNft } from '../src/solana/nft.ts';
import { SolanaRpc } from '../src/solana/rpc.ts';
import { sleep } from '../src/timers.ts';

const owners = process.argv.slice(2);
if (!owners.length) owners.push('9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM');
const TO = 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ';
const rpc = new SolanaRpc(fetchPost, ['https://api.mainnet-beta.solana.com']);
const wanted = process.env.KINDS?.split(',');
let bad = 0;
for (const address of owners) {
  const wallet = new SolanaWallet(rpc, new SolanaTokens(undefined), { address } as SolanaKeypair);
  const { nfts: all, more } = await wallet.nfts();
  const count = (which: (nft: SolanaNft) => boolean) => all.filter(which).length;
  console.log(`${address}: ${all.length} NFTs${more ? ' und mehr' : ''}, ${count(looksLikeBait)} verdächtig, ${count(isPosition)} Positionen, ${count((nft) => nft.frozen === true)} gesperrt`);
  const kinds = new Map<string, SolanaNft[]>();
  for (const nft of all) {
    const kind = isPosition(nft) ? 'position' : nft.tree?.v2 ? 'compressed v2' : nft.kind;
    kinds.set(kind, [...(kinds.get(kind) ?? []), nft]);
  }
  for (const [kind, nfts] of kinds) {
    if (wanted && !wanted.includes(kind)) continue;
    for (const nft of nfts.filter((entry) => !entry.frozen).slice(0, 3)) {
      await sleep(2500);
      try {
        const plan = await wallet.prepareNftSend(nft, nftTitle(nft), TO);
        console.log(`  ✔ ${kind} ${plan.what}: Kosten ${plan.costLamports} Lamports`);
      } catch (error) {
        const right = kind === 'position';
        if (!right) bad++;
        console.log(`  ${right ? '✔ abgelehnt' : '✘'} ${kind} ${nftTitle(nft)}: ${(error as Error).message}`);
      }
    }
  }
}
process.exit(bad ? 1 : 0);

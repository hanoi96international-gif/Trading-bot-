// Which funds, stocks, metals and baskets of the tab "ETF" can the app's swap buy on Solana, and what is lost on the way?
// 100 $ of USDC to the token and back over the app's quote of Jupiter (no price needed; half of the loss is one way).
// NODE_USE_ENV_PROXY=1 [NUR=VTx,SPYx] npx tsx notes/aktien-etf/kaufbar-solana.ts [kinds: fund,stock,…] [from] [count]
import { SOLANA_CHAIN } from '../../src/bots.ts';
import { buyableTokens } from '../../src/buyable.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const only = process.env.NUR?.split(',');
const kinds = (process.argv[2] ?? 'fund').split(',');
const [from, count] = [Number(process.argv[3] ?? 0), Number(process.argv[4] ?? 25)];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function quote(from: string, to: string, amount: bigint): Promise<{ out: bigint; way: string } | string> {
  const query = new URLSearchParams({ inputMint: from, outputMint: to, amount: String(amount), slippageBps: '50', restrictIntermediateTokens: 'true' });
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://lite-api.jup.ag/swap/v1/quote?${query}`);
    await pause(1_050); // about 60 calls a minute are allowed
    if (response.status === 429 && attempt < 4) {
      await pause(5_000);
      continue;
    }
    const json = (await response.json().catch(() => ({}))) as { outAmount?: string; error?: string; routePlan?: { swapInfo: { label: string } }[] };
    if (!json.outAmount) return json.error ?? `HTTP ${response.status}`;
    return { out: BigInt(json.outAmount), way: (json.routePlan ?? []).map((step) => step.swapInfo.label).join(' → ') };
  }
}

const listed = buyableTokens(SOLANA_CHAIN).map((token) => ({ address: token.address, symbol: token.symbol, kind: token.kind as string, liquidityUsd: token.liquidityUsd }));
const wanted = only
  ? RWA_TOKENS.filter((token) => token.solana && only.includes(token.symbol)).map((token) => ({ address: token.solana!.address, symbol: token.symbol, kind: 'nur', liquidityUsd: token.solana!.liquidityUsd }))
  : listed.filter((token) => kinds.includes(token.kind)).slice(from, from + count);
console.log(`${wanted.length} Token, in der Auswahl des Sparplans auf Solana insgesamt ${listed.length}`);
let good = 0;
for (const token of wanted) {
  const there = await quote(USDC, token.address, 100_000_000n);
  const back = typeof there === 'string' ? there : await quote(token.address, USDC, there.out);
  const lost = typeof back === 'string' ? undefined : (100 - Number(back.out) / 1e6) / 2;
  if (lost !== undefined && lost <= 2) good++;
  console.log(`${lost === undefined ? 'KEINER' : lost <= 2 ? 'gut   ' : 'TEUER '} ${token.symbol.padEnd(12)} ${token.kind.padEnd(10)} ${String(Math.round(token.liquidityUsd / 1000)).padStart(6)}k ${lost === undefined ? (there as string) : `${lost.toFixed(2)} % je Weg`} ${typeof there === 'string' ? '' : there.way}`);
}
console.log(`${good} von ${wanted.length} für 100 $ mit höchstens 2 % Verlust je Weg kaufbar`);

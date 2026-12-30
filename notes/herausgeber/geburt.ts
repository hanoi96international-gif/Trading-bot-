// Arbitrum: the first logs of a token (one address a question: 10M blocks at once), then its transaction
import { rpc } from './werk.ts';
const URL_ = 'https://arb1.arbitrum.io/rpc';
const head = Number(await rpc(URL_, 'eth_blockNumber', []));
const STEP = 9_999_999;
await Promise.all(process.argv.slice(2).map(async (raw) => {
  const token = raw.toLowerCase();
  let first: any;
  const starts = Array.from({ length: Math.ceil(head / (STEP + 1)) }, (_, i) => i * (STEP + 1) + 1).reverse();
  let empty = 0;
  for (let i = 0; i < starts.length; i += 3) {
    const answers = await Promise.all(starts.slice(i, i + 3).map((from) => rpc(URL_, 'eth_getLogs', [{ address: token, topics: ['0x1cf3b03a6cf19fa2baba4df148e9dcabedea7f8a5c07840e207e5c089be95d3e'], fromBlock: `0x${from.toString(16)}`, toBlock: `0x${Math.min(head, from + STEP).toString(16)}` }]).catch((e: Error) => { if (!empty++) console.log(token, from, e.message.slice(0, 160)); return []; })));
    first = answers.flat().sort((a: any, b: any) => Number(a.blockNumber) - Number(b.blockNumber))[0];
    if (first) break;
  }
  if (!first) { console.log(token, 'kein Log'); return; }
  const inBlock = await rpc(URL_, 'eth_getLogs', [{ fromBlock: first.blockNumber, toBlock: first.blockNumber }]).catch((e: Error) => { console.log(token, 'Block-Logs', e.message.slice(0, 80)); return []; });
  const receipt = { contractAddress: '?', logs: inBlock.filter((l: any) => l.transactionHash === first.transactionHash) };
  const tx = await rpc(URL_, 'eth_getTransactionByHash', [first.transactionHash]);
  const seen = new Map<string, number>();
  for (const l of receipt.logs) { const k = `${l.address} ${l.topics[0]?.slice(0, 10)} [${l.topics.slice(1).map((t: string) => t.slice(-40)).join(',')}] ${l.data.length / 2 - 1}B`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  console.log(`${token}: Block ${Number(first.blockNumber)}, Tx ${first.transactionHash} von ${tx.from} an ${tx.to} ${tx.input.slice(0, 10)} (${tx.input.length / 2 - 1} B) neu ${receipt.contractAddress}\n${[...seen].slice(0, 12).map(([k, n]) => `     ${n}x ${k}`).join('\n')}`);
}));

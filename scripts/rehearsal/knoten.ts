// What the nodes of the app can work out without sending anything: eth_simulateV1 (several transactions in a row) and
// eth_call with a state override (code at the wallet's address for one call).
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/knoten.ts
import { CHAINS } from '../../src/chains.ts';
import { MULTICALL3_CODE } from '../../src/multicall3-code.ts';

const ME = '0x1111222233334444555566667777888899990000';
const GET_CHAIN_ID = '0x3408e470';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

async function ask(url: string, method: string, params: unknown[]): Promise<{ result?: any; error?: string }> {
  try {
    const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
    const text = await answer.text();
    try {
      const json = JSON.parse(text);
      return json.error ? { error: `${json.error.code} ${String(json.error.message).slice(0, 60)}` } : { result: json.result };
    } catch {
      return { error: `HTTP ${answer.status} ${text.slice(0, 60)}` };
    }
  } catch (error) {
    return { error: (error as Error).message };
  }
}

const rows = await Promise.all(CHAINS.flatMap((chain) => [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])].map(async (url) => {
  const simulated = await ask(url, 'eth_simulateV1', [{ blockStateCalls: [{ calls: [{ from: ME, to: MULTICALL3, data: GET_CHAIN_ID }] }], validation: false, traceTransfers: false }, 'latest']);
  const placed = await ask(url, 'eth_call', [{ from: ME, to: ME, data: GET_CHAIN_ID }, 'latest', { [ME]: { code: MULTICALL3_CODE } }]);
  const id = BigInt(chain.id);
  const sim = simulated.error ?? (BigInt(simulated.result?.[0]?.calls?.[0]?.returnData || 0) === id ? 'ja' : 'falsche Antwort');
  const code = placed.error ?? (placed.result !== '0x' && BigInt(placed.result) === id ? 'ja' : 'falsche Antwort');
  return `${chain.id.padEnd(6)} ${new URL(url).host.padEnd(40)} eth_simulateV1: ${sim.padEnd(50)} Code an der Wallet: ${code}`;
})));
console.log(rows.join('\n'));

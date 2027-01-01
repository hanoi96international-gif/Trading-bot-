// Is a node fit as a backup RPC of the app? Chain, newest block against the chain's first node, the code of a contract, 50 reads
// bundled by Multicall3, logs, an old block, 20 requests at once, and CORS (the web app). Sends nothing.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/tempo/knoten-pruefen.ts [chain url]…    without arguments: all nodes of the app
import { CHAINS } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';
import { MULTICALL3, aggregate3Data } from '../../src/multicall.ts';

interface Answer {
  ms: number;
  result?: string;
  error?: string;
  cors?: string | null;
}
const ask = async (url: string, method: string, params: unknown[]): Promise<Answer> => {
  const at = Date.now();
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://example.github.io' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(12_000),
    });
    const text = await response.text();
    const cors = response.headers.get('access-control-allow-origin');
    try {
      const out = JSON.parse(text) as { result?: string; error?: { message?: string } };
      return { ms: Date.now() - at, result: out.result, error: out.error?.message?.slice(0, 100), cors };
    } catch {
      return { ms: Date.now() - at, error: `HTTP ${response.status} ${text.slice(0, 60)}`, cors };
    }
  } catch (error) {
    return { ms: Date.now() - at, error: (error as Error).message.slice(0, 80) };
  }
};
const args = process.argv.slice(2);
const nodes = args.length ? args.flatMap((each, at) => (at % 2 ? [] : [[each, args[at + 1]!] as const])) : CHAINS.flatMap((chain) => [chain.rpcUrl, ...(chain.fallbackRpcUrls ?? [])].map((url) => [chain.id, url] as const));
const lines = await Promise.all(
  nodes.map(async ([id, url]) => {
    const chain = CHAINS.find((each) => each.id === id)!;
    const manager = (['uniswap-v3', 'uniswap-v4', 'aero'] as const).map((dex) => dexContracts(dex, id)?.positionManager).find(Boolean) ?? MULTICALL3;
    const [chainId, block, first, code] = await Promise.all([ask(url, 'eth_chainId', []), ask(url, 'eth_blockNumber', []), ask(chain.rpcUrl, 'eth_blockNumber', []), ask(url, 'eth_getCode', [manager, 'latest'])]);
    const newest = Number(block.result);
    const one = [{ to: manager, data: '0xc45a0155' }, 'latest'];
    const bundle = await ask(url, 'eth_call', [{ to: MULTICALL3, data: aggregate3Data(Array.from({ length: 50 }, () => ({ to: manager, data: '0xc45a0155' }))) }, 'latest']);
    const logs = newest ? await ask(url, 'eth_getLogs', [{ address: manager, fromBlock: `0x${(newest - 900).toString(16)}`, toBlock: `0x${newest.toString(16)}` }]) : undefined;
    const burst = await Promise.all(Array.from({ length: 20 }, () => ask(url, 'eth_call', one)));
    const good = burst.filter((each) => !each.error).length;
    return `${chain.name.padEnd(16)} ${new URL(url).host.padEnd(40)} Chain ${chainId.result ? (BigInt(chainId.result) === BigInt(id) ? '✔' : '✘ ' + chainId.result) : `✘ ${chainId.error}`} · ${newest ? `${newest - Number(first.result)} Blöcke` : `✘ kein Block: ${block.error}`} · Code ${code.result && code.result.length > 2 ? '✔' : `✘ ${code.error ?? 'leer'}`} · Bündel ${bundle.result && bundle.result.length > 200 ? `${bundle.ms} ms` : `✘ ${bundle.error ?? 'leer'}`} · Logs ${!logs || logs.error ? `✘ ${logs?.error ?? ''}` : '✔'} · zugleich ${good}/20 · CORS ${chainId.cors ? '✔' : '✘'}`;
  }),
);
for (const line of lines) console.log(line);

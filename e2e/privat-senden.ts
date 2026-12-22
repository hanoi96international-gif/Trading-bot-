// Check of the private RPCs (src/private-rpc.ts) against the real services, without money: each is asked for its chain and
// for a transaction nobody sent, then offered a signed swap-like transaction of a throwaway key that has no funds. A
// service that speaks the protocol answers with a hash or refuses it for the missing funds; nothing can be mined.
// Needs rpc.mevblocker.io, rpc.flashbots.net, bscrpc.pancakeswap.finance and rpc.48.club. npm run check:privat
import { Transaction, Wallet, parseUnits, toBeHex } from 'ethers';
import { PRIVATE_CHAINS, hideable, privateRouteOf } from '../src/private-rpc.ts';

const ask = async (url: string, method: string, params: unknown[]) => {
  const from = Date.now();
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }), signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    return { status: response.status, ms: Date.now() - from, text: text.slice(0, 300), answer: ((): { result?: unknown; error?: { message?: string } } => { try { return JSON.parse(text); } catch { return {}; } })() };
  } catch (error) {
    return { status: 0, ms: Date.now() - from, text: String((error as Error).cause ?? error), answer: {} as { result?: unknown; error?: { message?: string } } };
  }
};

let bad = 0;
for (const chainId of PRIVATE_CHAINS) {
  for (const url of privateRouteOf(chainId)!.urls) {
    const chain = await ask(url, 'eth_chainId', []);
    const key = new Wallet(Wallet.createRandom().privateKey);
    // a call with data, as every swap has (plain transfers are not sent privately)
    const raw = await key.signTransaction({ to: '0x000000000000000000000000000000000000dEaD', data: '0x12345678', value: 0n, nonce: 0, gasLimit: 60_000n, maxFeePerGas: parseUnits('3', 'gwei'), maxPriorityFeePerGas: parseUnits('1', 'gwei'), chainId: Number(chainId), type: 2 });
    if (hideable(raw)?.hash !== Transaction.from(raw).hash) throw new Error('Hash');
    const sent = await ask(url, 'eth_sendRawTransaction', [raw]);
    const speaks = sent.status !== 0 && (typeof sent.answer.result === 'string' || typeof sent.answer.error?.message === 'string');
    const right = chain.answer.result === undefined || BigInt(String(chain.answer.result)) === BigInt(toBeHex(Number(chainId)));
    if (!speaks || !right) bad++;
    console.log(`${speaks && right ? '✔' : '✘'} Chain ${chainId} ${url}: Chain-Antwort ${chain.status} ${JSON.stringify(chain.answer.result ?? chain.text)} (${chain.ms} ms); Transaktion ohne Guthaben ${sent.status} ${sent.answer.result ? `angenommen ${String(sent.answer.result).slice(0, 12)}…` : `abgelehnt: ${sent.answer.error?.message ?? sent.text}`} (${sent.ms} ms)`);
  }
}
process.exit(bad ? 1 : 0);

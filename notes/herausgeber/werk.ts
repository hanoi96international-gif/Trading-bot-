// creation of a contract: block (binary search over eth_getCode on a node that keeps old states), transaction, its logs
const NODES: Record<string, string[]> = {
  57073: ['https://rpc-gel.inkonchain.com', 'https://rpc-qnd.inkonchain.com'], 42161: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com'], 8453: ['https://mainnet.base.org', 'https://base.drpc.org'],
  196: ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'], 5000: ['https://rpc.mantle.xyz', 'https://mantle-rpc.publicnode.com'], 56: ['https://1rpc.io/bnb', 'https://bsc-rpc.publicnode.com'], 1: ['https://1rpc.io/eth', 'https://ethereum-rpc.publicnode.com'], 4663: ['https://rpc.mainnet.chain.robinhood.com'], 10: ['https://mainnet.optimism.io'], 999: ['https://hyperliquid.drpc.org', 'https://rpc.hyperliquid.xyz/evm'], 43114: ['https://avalanche-c-chain-rpc.publicnode.com'],
};
export async function rpc(url: string, method: string, params: unknown[]): Promise<any> {
  for (let i = 0; ; i++) {
    const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch((e) => ({ error: { message: String(e) } }));
    if (!answer.error) return answer.result;
    if (/rate|limit|too many|429/i.test(answer.error.message) && i < 6) { await new Promise((r) => setTimeout(r, 800 * (i + 1))); continue; }
    throw new Error(answer.error.message);
  }
}
const hex = (n: number) => `0x${n.toString(16)}`;
export async function creation(chainId: string, address: string) {
  let last = '';
  for (const url of NODES[chainId]!) {
    try {
      let [low, high] = [1, Number(await rpc(url, 'eth_blockNumber', []))];
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const code = await rpc(url, 'eth_getCode', [address, hex(middle)]);
        if (code && code !== '0x') high = middle; else low = middle + 1;
      }
      const block = await rpc(url, 'eth_getBlockByNumber', [hex(low), true]);
      const logs = await rpc(url, 'eth_getLogs', [{ fromBlock: hex(low), toBlock: hex(low) }]).catch((e) => { console.log('Logs:', (e as Error).message.slice(0, 90)); return rpc(url, 'eth_getLogs', [{ address, fromBlock: hex(low), toBlock: hex(low) }]).catch(() => []); });
      const mine = logs.filter((log: any) => log.address.toLowerCase() === address.toLowerCase());
      const hash = mine[0]?.transactionHash;
      const tx = block.transactions.find((t: any) => t.hash === hash) ?? block.transactions.find((t: any) => t.to === null) ?? block.transactions.at(-1);
      return { url, block: low, time: new Date(Number(block.timestamp) * 1000).toISOString(), tx, logs: logs.filter((log: any) => log.transactionHash === tx?.hash) };
    } catch (error) { last = `${url}: ${(error as Error).message.slice(0, 120)}`; }
  }
  throw new Error(last);
}
if (process.argv[1]?.endsWith('werk.ts') && process.argv[2]) {
  for (const arg of process.argv.slice(2)) {
    const [chainId, address] = arg.split(':') as [string, string];
    try {
      const { url, block, time, tx, logs } = await creation(chainId, address);
      console.log(`${chainId} ${address}: Block ${block} (${time}) an ${url}\n  Tx ${tx.hash} von ${tx.from} an ${tx.to} Selektor ${tx.input.slice(0, 10)} (${(tx.input.length - 2) / 2} Bytes)`);
      const seen = new Map<string, number>();
      for (const log of logs) { const k = `${log.address} ${log.topics[0]?.slice(0, 10)} (${log.topics.length} Themen, ${(log.data.length - 2) / 2} Bytes)`; seen.set(k, (seen.get(k) ?? 0) + 1); }
      console.log([...seen].map(([k, n]) => `    ${n}x ${k}`).join('\n'));
    } catch (error) { console.log(arg, (error as Error).message); }
  }
}

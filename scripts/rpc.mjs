// The chains themselves, for the scripts that write the catalogs: one eth_call over a public RPC, tried again after a
// pause (the RPCs limit the requests).

/** Public RPCs by chain id (Arc has none here). */
export const RPCS = {
  8453: 'https://mainnet.base.org',
  1: 'https://ethereum-rpc.publicnode.com',
  56: 'https://bsc-rpc.publicnode.com',
  42161: 'https://arb1.arbitrum.io/rpc',
  10: 'https://mainnet.optimism.io',
  137: 'https://polygon-bor-rpc.publicnode.com',
  43114: 'https://avalanche-c-chain-rpc.publicnode.com',
  4663: 'https://rpc.mainnet.chain.robinhood.com',
  57073: 'https://rpc-gel.inkonchain.com',
  196: 'https://rpc.xlayer.tech',
  5000: 'https://rpc.mantle.xyz',
  999: 'https://rpc.hypurrscan.io',
};

/** The result of one eth_call at the newest block; throws after the fifth try without one. */
export async function ethCall(chainId, to, data) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(RPCS[chainId], {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
      });
      const body = await response.json();
      if (typeof body.result !== 'string') throw new Error(body.error?.message ?? `HTTP ${response.status}`);
      return body.result;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
}

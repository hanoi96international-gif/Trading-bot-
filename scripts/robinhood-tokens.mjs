// Every token of Robinhood's factory on Robinhood Chain, for the scripts that write the catalogs (rwa-katalog.mjs: the
// funds, token-liste.mjs: the stocks). The factory announces each new token in an event (address, name, symbol);
// CoinGecko lists new ones late (NASA, DRAM, JEPQ, BND and RVI were missing on 16.12.2026, MNST on 22.12.2026).
import { AbiCoder } from 'ethers';

const RPC = 'https://rpc.mainnet.chain.robinhood.com';
const FACTORY = '0x4783c67b63de2b358ac5951a7d41f47a38f3c046';
const TOKEN_CREATED = '0xd9b0c6a1c0de228715ad0fa09f3259686ee84f8cc675e03ef7e47a9cdafa76d6';
/** The RPC answers up to 10 million blocks a query for the logs of one contract. */
const STEP = 10_000_000;

async function rpc(method, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const body = await response.json();
      if (body.error) throw new Error(body.error.message);
      return body.result;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

/** The tokens: address (small letters), name and symbol as the contract has them. */
export async function robinhoodTokens() {
  const hex = (block) => `0x${block.toString(16)}`;
  const latest = Number(await rpc('eth_blockNumber', []));
  const tokens = [];
  for (let from = 0; from <= latest; from += STEP) {
    const logs = await rpc('eth_getLogs', [{ fromBlock: hex(from), toBlock: hex(Math.min(latest, from + STEP - 1)), address: FACTORY, topics: [TOKEN_CREATED] }]);
    for (const log of logs) {
      const [address, name, symbol] = AbiCoder.defaultAbiCoder().decode(['address', 'string', 'string'], log.data);
      tokens.push({ address: address.toLowerCase(), name: name.replace(/\s+/g, ' ').trim(), symbol: symbol.trim() });
    }
  }
  return tokens;
}

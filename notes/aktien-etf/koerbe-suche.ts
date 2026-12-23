// Finds baskets of tokenized stocks and funds without knowing their names: contracts that moved several different stock
// tokens lately and still hold them (a basket's vault, or the basket token itself), and the tokens minted or burned in
// the same transactions (the basket, where the vault is a contract of its own).
// Usage: npx tsx notes/aktien-etf/koerbe-suche.ts <chainId> [blocks per call] [seconds] [least value in $]
import { JsonRpcProvider, Contract, formatUnits, id } from 'ethers';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { stockTokens } from '../../src/stock-tokens.ts';

const CHAINS: Record<string, { rpc: string; screener: string; addresses: number }> = {
  '1': { rpc: 'https://ethereum-rpc.publicnode.com', screener: 'ethereum', addresses: 10 },
  '56': { rpc: 'https://bsc-rpc.publicnode.com', screener: 'bsc', addresses: 10 },
  '196': { rpc: 'https://rpc.xlayer.tech', screener: 'xlayer', addresses: 40 },
  '4663': { rpc: 'https://rpc.mainnet.chain.robinhood.com', screener: 'robinhood', addresses: 60 },
  '8453': { rpc: 'https://base-rpc.publicnode.com', screener: 'base', addresses: 10 },
  '42161': { rpc: 'https://arb1.arbitrum.io/rpc', screener: 'arbitrum', addresses: 60 },
  '57073': { rpc: 'https://rpc-gel.inkonchain.com', screener: 'ink', addresses: 40 },
};
const chain = process.argv[2]!;
const [span, seconds, least] = [Number(process.argv[3] ?? 5000), Number(process.argv[4] ?? 45), Number(process.argv[5] ?? 1000)];
const { rpc, screener, addresses } = CHAINS[chain]!;
const p = new JsonRpcProvider(rpc, Number(chain), { staticNetwork: true, batchMaxCount: 10 });
const T = id('Transfer(address,address,uint256)');
const abi = ['function symbol() view returns(string)', 'function name() view returns(string)', 'function totalSupply() view returns(uint256)', 'function decimals() view returns(uint8)', 'function balanceOf(address) view returns(uint256)'];

const stocks = new Map<string, { symbol: string; usd: number; decimals: number }>();
const funds = RWA_TOKENS.filter((x) => ['usa', 'sectors', 'regions', 'europe', 'world'].includes(x.kind));
for (const t of [...stockTokens(), ...funds]) for (const c of t.chains) if (c.chainId === chain && c.liquidityUsd > 0) stocks.set(c.address.toLowerCase(), { symbol: t.symbol, usd: 0, decimals: 18 });
const list = [...stocks.keys()];
for (let i = 0; i < list.length; i += 30) {
  const pairs = (await fetch(`https://api.dexscreener.com/tokens/v1/${screener}/${list.slice(i, i + 30).join(',')}`).then((r) => r.json()).catch(() => [])) as any[];
  for (const pair of pairs) { const s = stocks.get(pair.baseToken.address.toLowerCase()); if (s && !s.usd) s.usd = Number(pair.priceUsd ?? 0); }
}
await Promise.all(list.map(async (a) => { stocks.get(a)!.decimals = Number(await new Contract(a, abi, p).decimals().catch(() => 18)); }));
const got = new Map<string, Set<string>>();
const seenIn = new Map<string, Set<string>>();
let logs = 0, bad = 0, done = 0;
const until = Date.now() + seconds * 1000;
async function read(from: number, to: number, tokens: string[]): Promise<void> {
  try {
    const found = await p.getLogs({ address: tokens, topics: [T], fromBlock: from, toBlock: to });
    logs += found.length;
    for (const x of found)
      for (const side of [1, 2]) {
        const who = '0x' + x.topics[side]!.slice(26);
        if (!got.has(who)) { got.set(who, new Set()); seenIn.set(who, new Set()); }
        got.get(who)!.add(x.address.toLowerCase());
        if (seenIn.get(who)!.size < 6) seenIn.get(who)!.add(x.transactionHash);
      }
  } catch { if (to - from > 100 && Date.now() < until) { const mid = (from + to) >> 1; await read(from, mid, tokens); await read(mid + 1, to, tokens); } else bad++; }
}
const groups: string[][] = [];
for (let i = 0; i < list.length; i += addresses) groups.push(list.slice(i, i + addresses));
const head = await p.getBlockNumber();
await Promise.all(Array.from({ length: 4 }, async () => { while (Date.now() < until) { const n = done++; const [round, group] = [Math.floor(n / groups.length), groups[n % groups.length]!]; await read(head - (round + 1) * span + 1, head - round * span, group); } }));
console.log(`Chain ${chain}: ${list.length} Aktien und Fonds, je ${Math.floor(done / groups.length) * span} Blöcke, ${logs} Überweisungen, ${bad} Fehler, ${got.size} Empfänger`);
const many = [...got].filter(([, set]) => set.size >= 3).sort((a, b) => b[1].size - a[1].size).slice(0, 500);
const out: { usd: number; line: string }[] = [];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let entry = many.pop(); entry; entry = many.pop()) {
    const [who, set] = entry;
    const code = await p.getCode(who).catch(() => '0x');
    if (code === '0x' || code.length < 200) continue;
    const parts = await Promise.all([...set].map(async (a) => { const s = stocks.get(a)!; const b = (await new Contract(a, abi, p).balanceOf(who).catch(() => 0n)) as bigint; return { symbol: s.symbol, usd: Number(formatUnits(b, s.decimals)) * s.usd }; }));
    const usd = parts.reduce((sum, x) => sum + x.usd, 0);
    if (usd < least || parts.filter((x) => x.usd > usd * 0.02).length < 3) continue;
    const c = new Contract(who, abi, p);
    const [symbol, name, supply] = await Promise.all([c.symbol().catch(() => '-'), c.name().catch(() => ''), c.totalSupply().catch(() => 0n)]);
    const minted = new Set<string>();
    for (const hash of seenIn.get(who)!) {
      const receipt = await p.getTransactionReceipt(hash).catch(() => null);
      for (const x of receipt?.logs ?? []) if (x.topics[0] === T && x.topics.length === 3 && (BigInt(x.topics[1]!) === 0n || BigInt(x.topics[2]!) === 0n)) minted.add(x.address);
    }
    const issued = (await Promise.all([...minted].map(async (a) => { const t = new Contract(a, abi, p); return `${await t.symbol().catch(() => '?')} (${await t.name().catch(() => '?')}) ${a}`; }))).filter((x) => !/^(WETH|WBNB|USDC|USDT|USDG|variableDebt)/.test(x));
    out.push({ usd, line: `${who} ${symbol} ${name} | Umlauf ${Number(formatUnits(supply, 18)).toPrecision(4)} | ${Math.round(usd)} $ | ${parts.sort((a, b) => b.usd - a.usd).slice(0, 12).map((x) => `${x.symbol} ${Math.round((100 * x.usd) / usd)} %`).join(', ')}${issued.length ? ` | gibt aus: ${issued.slice(0, 5).join('; ')}` : ''}` });
  }
}));
for (const { line } of out.sort((a, b) => b.usd - a.usd).slice(0, 40)) console.log(line);
process.exit(0);

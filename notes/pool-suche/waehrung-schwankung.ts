// as fx-schwankung.ts, all feeds at once, one batch of 1,200 rounds each
import { Interface } from 'ethers';
import { ethCall } from '../../scripts/rpc.mjs';
import { aggregate3Data, decodeAggregate3, MULTICALL3 } from '../../src/multicall.ts';
import { RATE_FEEDS } from '../../src/exchange-rates.ts';
const I = new Interface(['function latestRoundData() view returns (uint80 id, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredIn)', 'function getRoundData(uint80) view returns (uint80 id, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredIn)']);
const DAY = 86_400;
await Promise.all(Object.entries(RATE_FEEDS).map(async ([code, { chainId, address }]) => {
  try {
    const last = I.decodeFunctionResult('latestRoundData', await ethCall(chainId, address, I.encodeFunctionData('latestRoundData')) as string);
    const phase = BigInt(last[0]) >> 64n, at = BigInt(last[0]) & ((1n << 64n) - 1n);
    const points = new Map<number, number>([[Math.floor(Number(last[3]) / DAY), Number(last[1])]]);
    const answers = await Promise.all([0, 300, 600].map(async (from) => {
      const ids = Array.from({ length: 300 }, (_, i) => at - BigInt(from + i + 1)).filter((id) => id > 0n);
      return ids.length ? decodeAggregate3(await ethCall(chainId, MULTICALL3, aggregate3Data(ids.map((id) => ({ to: address, data: I.encodeFunctionData('getRoundData', [(phase << 64n) | id]) })))) as string, ids.length) ?? [] : [];
    }));
    for (const entry of answers.flat()) {
      if (!entry.success) continue;
      const r = I.decodeFunctionResult('getRoundData', entry.returnData);
      const day = Math.floor(Number(r[3]) / DAY);
      if (day > 0 && !points.has(day)) points.set(day, Number(r[1]));
    }
    const days = [...points].sort((a, b) => a[0] - b[0]).slice(-182);
    const steps: number[] = [];
    for (let i = 1; i < days.length; i++) steps.push(Math.log(days[i]![1] / days[i - 1]![1]) / Math.sqrt(days[i]![0] - days[i - 1]![0]));
    console.log(code.padEnd(4), `${(Math.sqrt(steps.reduce((s, x) => s + x * x, 0) / steps.length * 365) * 100).toFixed(1)} % im Jahr`, `${days.length} Tage`, `Kurs ${days[0]![1]} → ${days.at(-1)![1]}`);
  } catch (error) { console.log(code, 'Fehler', (error as Error).message.slice(0, 100)); }
}));
process.exit(0);

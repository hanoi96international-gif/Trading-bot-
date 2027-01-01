// How much of the fee growth of Orca's and Raydium's pools fell far from the price (a swap that tears it away and one
// that brings it back): the pools' counters and those of all their ticks between 10 and 28 % off the price, noted now
// and compared with a later reading. Solana keeps no old states. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/solana-grenzen.ts merken <buch.json> <out.json>
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/solana-grenzen.ts vergleichen <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { tickArrayStart } from '../../src/solana/clmm-math.ts';
import { parseClmmPool } from '../../src/solana/clmm-programs.ts';
import { raydiumTickArrayAddress, raydiumTickGrowth } from '../../src/solana/raydium-clmm.ts';
import { SolanaRpc } from '../../src/solana/rpc.ts';
import { orcaTickArrayAddress, orcaTickGrowth } from '../../src/solana/whirlpool.ts';
import { post } from './app-liste.ts';

const node = new SolanaRpc(post as never, ['https://solana-rpc.publicnode.com']);
/** The free node refuses many calls in a row (429): again after a pause. */
const rpc = {
  async accounts(addresses: string[]) {
    for (let left = 5; ; left--) {
      try {
        return await node.accounts(addresses);
      } catch (error) {
        if (!left) throw error;
        await new Promise((resolve) => setTimeout(resolve, 3_000));
      }
    }
  },
};
interface Reading {
  at: number;
  dex: 'orca' | 'raydium';
  name: string;
  address: string;
  tick: number;
  spacing: number;
  usd: [number, number];
  whole: [string, string];
  /** Tick → what its pool counts beyond it. */
  ticks: [number, string, string][];
}
const read = async (dex: 'orca' | 'raydium', address: string, name: string, usd: [number, number], known?: number[]): Promise<Reading> => {
  const parse = (at: string, data: Uint8Array) => parseClmmPool(dex, at, data);
  const width = dex === 'orca' ? 88 : 60;
  const place = (at: string, start: number) => (dex === 'orca' ? orcaTickArrayAddress(at, start) : raydiumTickArrayAddress(dex, at, start));
  const growth = dex === 'orca' ? orcaTickGrowth : raydiumTickGrowth;
  const first = parse(address, (await rpc.accounts([address]))[0]!.data);
  const spacing = first.tickSpacing;
  const starts = new Set<number>();
  if (known) for (const tick of known) starts.add(tickArrayStart(tick, spacing, width));
  else {
    for (const side of [-1, 1]) for (let off = 1_000; off <= 2_500; off += Math.min(width * spacing, 500)) starts.add(tickArrayStart(first.tickCurrent + side * off, spacing, width));
  }
  const list = [...starts];
  const [own, ...arrays] = await rpc.accounts([address, ...list.map((start) => place(address, start))]);
  const pool = parse(address, own!.data);
  const ticks: Reading['ticks'] = [];
  arrays.forEach((account, i) => {
    if (!account) return;
    for (let k = 0; k < width; k++) {
      const tick = list[i]! + k * spacing;
      if (known ? !known.includes(tick) : Math.abs(tick - pool.tickCurrent) < 1_000) continue;
      const own = growth(account.data, tick, spacing);
      if (own && (own.feeOutsideA || own.feeOutsideB)) ticks.push([tick, String(own.feeOutsideA), String(own.feeOutsideB)]);
    }
  });
  return { at: Date.now(), dex, name, address, tick: pool.tickCurrent, spacing, usd, whole: [String(pool.feeGrowthGlobalA), String(pool.feeGrowthGlobalB)], ticks };
};

const [mode, file, out] = process.argv.slice(2);
if (mode === 'merken') {
  const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: any[] };
  const rows: Reading[] = [];
  for (const { pool, address, depth } of entries.filter(({ pool }) => pool.solana === 'orca' || pool.solana === 'raydium')) {
    try {
      const row = await read(pool.solana, address, pool.pair, [(depth.usd0 ?? 0) / 10 ** depth.decimals0, (depth.usd1 ?? 0) / 10 ** depth.decimals1]);
      rows.push(row);
      console.log(row.dex, row.name, 'Tick', row.tick, 'Abstand', row.spacing, 'Ticks darunter', row.ticks.filter(([tick]) => tick < row.tick).length, 'darüber', row.ticks.filter(([tick]) => tick > row.tick).length);
    } catch (error) {
      console.log(pool.pair, address, String(error).slice(0, 120));
    }
  }
  writeFileSync(out!, JSON.stringify(rows));
} else {
  const wrap = (value: bigint) => BigInt.asIntN(128, value);
  for (const then of JSON.parse(readFileSync(file!, 'utf8')) as Reading[]) {
    const now = await read(then.dex, then.address, then.name, then.usd, then.ticks.map(([tick]) => tick));
    const usd = (a: bigint, b: bigint) => Number(a) * then.usd[0] + Number(b) * then.usd[1];
    const whole = usd(wrap(BigInt(now.whole[0]) - BigInt(then.whole[0])), wrap(BigInt(now.whole[1]) - BigInt(then.whole[1])));
    const side = (below: boolean) =>
      then.ticks
        .filter(([tick]) => (below ? tick < then.tick && tick < now.tick : tick > then.tick && tick > now.tick))
        .flatMap(([tick, a, b]) => {
          const later = now.ticks.find((entry) => entry[0] === tick);
          return later ? [[tick, usd(wrap(BigInt(later[1]) - BigInt(a)), wrap(BigInt(later[2]) - BigInt(b))) / whole] as const] : [];
        })
        .filter(([, share]) => share >= -1e-6 && share <= 1.000001)
        .sort((a, b) => Math.abs(a[0] - then.tick) - Math.abs(b[0] - then.tick))
        .slice(0, 4)
        .map(([tick, share]) => `${tick - then.tick}: ${(share * 100).toFixed(1)} %`)
        .join(', ');
    console.log(`${then.dex} ${then.name} (${((now.at - then.at) / 3_600_000).toFixed(1)} h, Tick ${then.tick} → ${now.tick}): jenseits darunter ${side(true) || '–'} | darüber ${side(false) || '–'}`);
  }
}
process.exit(0);

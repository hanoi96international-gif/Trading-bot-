// How many tokens of the app get their price from a pool that holds next to nothing on the other side, and what they cost
// where both sides hold money. DexScreener's answers are kept in $S/einseitig-alle.json (delete it to ask again).
//   S=<scratchpad> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/kurs-einseitig.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CHAINS } from '../../src/chains.ts';
import { fundAddresses } from '../../src/fund-tokens.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { poolSide } from '../../src/screener.ts';
import { listedToken } from '../../src/token-list.ts';

const file = `${process.env.S}/einseitig-alle.json`;
const TIMES = 10;
const MIN = 1_000;
const num = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);
let next = 0;
async function ask(url: string): Promise<any> {
  for (let tries = 0; ; tries++) {
    const at = Math.max(next, Date.now());
    next = at + 205;
    await new Promise((resolve) => setTimeout(resolve, at - Date.now()));
    const answer = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    if (answer?.ok) return answer.json();
    if (tries > 4) throw new Error(url);
    next = Math.max(next, Date.now() + 5_000);
  }
}
/** So much money stands behind the price a pool names for a token: ten times its smaller side at most. */
function proof(pair: any, chainId: string, token: string): number {
  const side = poolSide(pair, chainId, token);
  if (!side) return 0;
  const base = String(pair.baseToken?.address).toLowerCase() === token;
  const [first, inSecond, other] = [num(pair.priceUsd), num(pair.priceNative), pair.liquidity?.[base ? 'quote' : 'base']];
  const price = base ? (inSecond ? first / inSecond : 0) : first;
  return other === undefined || !price ? side.liquidityUsd : Math.min(side.liquidityUsd, num(other) * price * TIMES);
}
function best(pairs: any[], chainId: string, token: string, by: (pair: any) => number): { usd: number; from: number } | undefined {
  let found: { usd: number; from: number } | undefined;
  for (const pair of pairs) {
    const side = poolSide(pair, chainId, token);
    if (side?.counts && side.priceUsd && by(pair) >= (found?.from ?? 0)) found = { usd: side.priceUsd, from: by(pair) };
  }
  return found;
}

const kept: Record<string, any[]> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
if (!Object.keys(kept).length) {
  const parts = CHAINS.filter(({ id }) => DEXSCREENER_CHAINS[id]).flatMap(({ id }) => {
    const own = everyToken(id);
    return Array.from({ length: Math.ceil(own.length / 30) }, (_, turn) => ({ id, part: own.slice(turn * 30, turn * 30 + 30) }));
  });
  console.log(`${parts.reduce((sum, { part }) => sum + part.length, 0)} Token, ${parts.length} Abfragen`);
  const ones = new Map<string, any[]>();
  const run = async <T>(list: readonly T[], work: (entry: T) => Promise<void>) => {
    let at = 0;
    const lane = async () => {
      while (at < list.length) await work(list[at++]!).catch((error) => console.log(String(error).slice(0, 120)));
    };
    await Promise.all(Array.from({ length: 8 }, lane));
  };
  await run(parts, async ({ id, part }) => {
    const raw = (await ask(`${DEXSCREENER_API}/tokens/v1/${DEXSCREENER_CHAINS[id]}/${part.join(',')}`)) as any[];
    for (const token of part) ones.set(`${id}:${token}`, raw.filter((pair) => [pair.baseToken?.address, pair.quoteToken?.address].some((address) => String(address).toLowerCase() === token)));
  });
  // those whose pool says nothing, or stands on one side: all of their pools
  const open = [...ones].filter(([key, pairs]) => {
    const [chainId, token] = key.split(':') as [string, string];
    const sure = pairs.some((pair) => {
      const side = poolSide(pair, chainId, token);
      return side?.counts && !side.lopsided && proof(pair, chainId, token) >= side.liquidityUsd * 0.999;
    });
    return pairs.length > 0 && !sure;
  });
  console.log(`${[...ones.values()].filter((pairs) => pairs.length).length} mit einem Pool, ${open.length} davon unsicher`);
  await run(open, async ([key]) => {
    const [chainId, token] = key.split(':') as [string, string];
    kept[key] = (await ask(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${token}`)) as any[];
  });
  writeFileSync(file, JSON.stringify(kept));
}

const funds = fundAddresses();
const lines: { order: number; text: string }[] = [];
const count = { same: 0, other: 0, lost: 0, none: 0 };
for (const [key, pairs] of Object.entries(kept)) {
  const [chainId, token] = key.split(':') as [string, string];
  const now = best(pairs, chainId, token, (pair) => poolSide(pair, chainId, token)!.liquidityUsd);
  const then = best(pairs, chainId, token, (pair) => proof(pair, chainId, token));
  if (!now || now.from < MIN) {
    count.none++;
    continue;
  }
  const name = `${chainId} ${funds.get(key)?.symbol ?? listedToken(chainId, token)?.symbol ?? '?'} ${token.slice(0, 10)}`;
  if (!then || then.from < MIN) {
    count.lost++;
    lines.push({ order: 1e6 + now.from, text: `KEIN KURS MEHR ${name}: ${now.usd} aus ${Math.round(now.from)} $ (belegt ${Math.round(then?.from ?? 0)} $${then && then.usd !== now.usd ? `, dort ${then.usd}` : ''})` });
    continue;
  }
  const factor = Math.max(now.usd / then.usd, then.usd / now.usd);
  if (factor < 1.03) count.same++;
  else {
    count.other++;
    lines.push({ order: factor, text: `ANDERER KURS ${name}: ${now.usd} aus ${Math.round(now.from)} $ -> ${then.usd} aus ${Math.round(then.from)} $` });
  }
}
console.log(count);
console.log(lines.sort((a, b) => b.order - a.order).map(({ text }) => text).join('\n'));
process.exit(0);

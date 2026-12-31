// What the services answer goes through these readers. An answer can arrive cut, with holes or with nonsense in it: one
// broken entry may cost that entry, never the whole list, and nothing may come out that is no number.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as src from '../src/pool-sources.ts';
import * as mp from '../src/market-price.ts';
import * as hc from '../src/hypercore.ts';
import * as rwa from '../src/rwa.ts';
import * as sm from '../src/app/stock-market.ts';
import * as lt from '../src/app/live-trading.ts';
import * as pools from '../src/pools.ts';
import * as orders from '../src/app/solana-positions.ts';
import * as links from '../src/app/payment-link.ts';
import * as worth from '../src/app/worth-history.ts';
import * as bots from '../src/bots.ts';
import * as hf from '../src/hyperliquid-funds.ts';
import * as merkl from '../src/merkl.ts';
let seed = Number(process.env.SEED ?? 11);
const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = <T>(l: T[]) => l[Math.floor(r() * l.length)]!;

const JUNK = [null, '', -1, 'NaN', {}, [], 1e308, '1e999', true, '0x', 'abc', [null], 0, '-5', undefined];
/** A copy with holes and nonsense in it, each part with the chance `p`. */
const mutate = (v: any, p: number): any => (r() < p ? pick(JUNK) : Array.isArray(v) ? v.slice(0, 40).map((x) => mutate(x, p)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mutate(x, p)])) : v);
const parsers: [string, (raw: any) => unknown][] = [
  ['parseKyberPools', (x) => src.parseKyberPools(x)],
  ['parseKyberV4Key', (x) => src.parseKyberV4Key(x)],
  ['parseMerklPools', (x) => src.parseMerklPools(x)],
  ['parseGeckoPools', (x) => src.parseGeckoPools(x, 'base')],
  ['parseGeckoTopPools', (x) => src.parseGeckoTopPools(x, 'base')],
  ['parseGeckoPage', (x) => src.parseGeckoPage(x, 'base')],
  ['parseDexscreenerPools', (x) => src.parseDexscreenerPools(x, '8453', new Map())],
  ['parseDexscreenerSolana', (x) => src.parseDexscreenerSolana(x, new Map())],
  ['marketPools', (x) => mp.marketPools(x)],
  ['parseSpotMarket', (x) => hc.parseSpotMarket(x)],
  ['parseSpotBalances', (x) => hc.parseSpotBalances(x)],
  ['parseBook', (x) => hc.parseBook(x)],
  ['parsePerpAccount', (x) => hc.parsePerpAccount(x)],
  ['parseVaultEquities', (x) => hc.parseVaultEquities(x)],
  ['parseVaultRecord', (x) => hc.parseVaultRecord(x)],
  ['parseOrderResult', (x) => hc.parseOrderResult(x)],
  ['parseExchange', (x) => hc.parseExchange(x)],
  ['parseRwaLive', (x) => rwa.parseRwaLive(x, '8453')],
  ['parseJupiterTokens', (x) => sm.parseJupiterTokens(x)],
  ['parseLiveTrading', (x) => lt.parseLiveTrading(x)],
  ['parseGeckoTrading', (x) => lt.parseGeckoTrading(x)],
  ['finderPools', (x) => pools.finderPools(Array.isArray(x) ? x : Array.isArray(x?.data) ? x.data : [])],
  ['parseOrcaPools', (x) => (orders as any).parseOrcaPools(x)],
  ['parseRaydiumPools', (x) => (orders as any).parseRaydiumPools(x)],
  ['parseMeteoraPools', (x) => (orders as any).parseMeteoraPools(x)],
  ['loadBots', (x) => bots.loadBots(x)],
  ['parseState', (x) => bots.parseState(JSON.stringify(x))],
  ['parseWorth', (x) => worth.parseWorth(JSON.stringify(x))],
  ['readLink', (x) => links.readLink(typeof x === 'string' ? x : JSON.stringify(x) ?? '')],
  ...Object.entries(hf).filter(([n, f]) => /^parse/.test(n) && typeof f === 'function').map(([n, f]) => [`hf.${n}`, (x: any) => (f as any)(x)] as [string, any]), ...Object.entries(merkl).filter(([n, f]) => /^parse/.test(n) && typeof f === 'function').map(([n, f]) => [`merkl.${n}`, (x: any) => (f as any)(x, '8453', '0x000000000000000000000000000000000000dEaD')] as [string, any]),
];

const files = readdirSync('test/fixtures').filter((f) => f.endsWith('.json')).map((f) => { try { return [f, JSON.parse(readFileSync('test/fixtures/' + f, 'utf8'))] as const; } catch { return undefined; } }).filter(Boolean) as (readonly [string, any])[];

/** The first number in it that is none, with its place. */
const nan = (v: any, path = '', depth = 0): string | undefined => { if (typeof v === 'number' && (Number.isNaN(v) || !Number.isFinite(v))) return `${path} = ${v}`; if (v && typeof v === 'object' && depth < 5) for (const [k, x] of v instanceof Map ? v.entries() : Object.entries(v)) { const f = nan(x, `${path}.${String(k).slice(0, 20)}`, depth + 1); if (f) return f; } return undefined; };

test('damaged answers: a broken entry costs that entry, and no NaN or Infinity comes out', () => {
  const bad = new Map<string, string>();
  for (let round = 0; round < 60; round++) {
    for (const [name, data] of files) {
      const raw = mutate(data, pick([0.002, 0.02, 0.2]));
      for (const [reader, read] of parsers) {
        try {
          const wrong = nan(read(raw));
          if (wrong) bad.set(`${reader}: ${wrong.replace(/\.\d+/g, '.#')}`, name);
        } catch (error) {
          // an answer of another kind is refused in words; everything else is a reader that stumbled
          if (!/unerwartete Antwort/.test((error as Error).message)) bad.set(`${reader}: ${(error as Error).message.slice(0, 90)}`, name);
        }
      }
    }
  }
  assert.deepEqual([...bad].map(([what, file]) => `${what} [${file}]`), []);
});
